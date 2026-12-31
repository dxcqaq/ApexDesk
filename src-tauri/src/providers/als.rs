use chrono::Utc;
use scraper::{ElementRef, Html, Selector};
use serde::Deserialize;

use crate::domain::{
    encode_path_segment, CardOrigin, DataNamespace, EquippedTracker, EvidenceItem, History,
    HistoryUnavailableReason, LookupKind, LookupRequest, Platform, PlayerRef, RankedCard, Snapshot,
    SourceId, SquadStatus, Teammates, WeaponDamageNote, SCHEMA_VERSION,
};
use crate::error::{AppError, ErrorCode};
use crate::metrics::{compute_window_metrics, DEFAULT_RECENT_WINDOW};
use crate::providers::{is_verification_interstitial, HttpResponse, HttpTransport};

#[derive(Debug, Deserialize)]
struct AlsRecentProfileJson {
    u: String,
    p: String,
    n: String,
    #[serde(default)]
    l: String,
    #[serde(default)]
    r: String,
    #[serde(default)]
    d: i32,
    #[serde(default)]
    x: i32,
}

pub fn build_als_url(req: &LookupRequest) -> String {
    let plat = req.platform.as_str();
    match req.kind {
        LookupKind::AlsProfileKey | LookupKind::VerifiedUid => {
            format!(
                "https://apexlegendsstatus.com/profile/uid/{plat}/{}",
                req.query
            )
        }
        LookupKind::EaName => {
            let encoded = encode_path_segment(&req.query);
            format!("https://apexlegendsstatus.com/profile/{plat}/{encoded}")
        }
    }
}

pub async fn fetch_als_snapshot(
    transport: &dyn HttpTransport,
    req: &LookupRequest,
) -> Result<Snapshot, AppError> {
    let url = build_als_url(req);
    let resp = transport.get(&url).await?;
    let fetched_at = Utc::now().to_rfc3339();
    parse_als_http_response(&resp, req, &url, &fetched_at)
}

pub fn parse_als_http_response(
    resp: &HttpResponse,
    req: &LookupRequest,
    source_url: &str,
    fetched_at_utc: &str,
) -> Result<Snapshot, AppError> {
    match resp.status {
        429 => {
            return Err(AppError::rate_limited(
                match resp.retry_after_s {
                    Some(s) => {
                        format!("Apex Legends Status 触发限流（HTTP 429），请在 {s} 秒后重试。")
                    }
                    None => "Apex Legends Status 触发限流（HTTP 429），请稍后重试或直接打开原站。"
                        .into(),
                },
                resp.retry_after_s,
            ));
        }
        401 | 403 => {
            return Err(AppError::new(
                ErrorCode::VerificationRequired,
                format!(
                    "Apex Legends Status 拒绝访问（HTTP {}），来源暂时限制查询，请打开原站查看。",
                    resp.status
                ),
            ));
        }
        404 => {
            return Err(AppError::not_found(
                "未在 Apex Legends Status 找到该 PC 玩家，请核对编号、平台或资料可见性。",
            ));
        }
        s if s >= 500 => {
            return Err(AppError::new(
                ErrorCode::SourceChanged,
                format!("Apex Legends Status 暂时返回服务端异常（HTTP {s}），请稍后重试。"),
            ));
        }
        _ => {}
    }

    if is_verification_interstitial(&resp.body) {
        return Err(AppError::new(
            ErrorCode::VerificationRequired,
            "Apex Legends Status 返回人机验证页面，程序不会绕过验证；请打开原站查看或使用手动粘贴导入。",
        ));
    }

    parse_als_html(&resp.body, req, source_url, fetched_at_utc)
}

pub fn parse_als_html(
    html: &str,
    req: &LookupRequest,
    source_url: &str,
    fetched_at_utc: &str,
) -> Result<Snapshot, AppError> {
    if is_verification_interstitial(html) {
        return Err(AppError::new(
            ErrorCode::VerificationRequired,
            "来源返回安全验证页，已停止请求；请打开原站查看或手动导入。",
        ));
    }

    let lower = html.to_ascii_lowercase();
    if lower.contains("player not found") || lower.contains("could not find this player") {
        return Err(AppError::not_found(
            "来源明确提示未找到该玩家，请核对 EA ID、数字编号或平台。",
        ));
    }
    if lower.contains("sign in to view") || lower.contains("please log in to continue") {
        return Err(AppError::new(
            ErrorCode::VerificationRequired,
            "来源要求登录后查看，本应用不代登账号；请打开原站查看。",
        ));
    }

    let doc = Html::parse_document(html);
    let profile_script_sel = Selector::parse("script#alsRecentProfile").unwrap();
    let Some(script_el) = doc.select(&profile_script_sel).next() else {
        // Distinguish HTML shell (JS-hydrated) from not_found!
        let shell_msg = match req.kind {
            LookupKind::EaName => {
                "Apex Legends Status 的 EA 昵称页仅返回前端壳（需浏览器脚本加载），当前免密钥程序直读无法直接解析。请改用 ALS 数字档案号查询，或点击“打开原站”查看后粘贴导入。"
            }
            LookupKind::AlsProfileKey | LookupKind::VerifiedUid => {
                "来源仅返回网页壳（未包含静态档案块），可能是该数字档案尚未被静态缓存或编号无效；请点击“打开原站”确认。"
            }
        };
        return Err(AppError::new(ErrorCode::SourceChanged, shell_msg));
    };

    let raw_json: String = script_el.text().collect();
    let parsed_profile: AlsRecentProfileJson =
        serde_json::from_str(raw_json.trim()).map_err(|_| {
            AppError::new(
                ErrorCode::SourceChanged,
                "网页档案数据格式已变化，无法可靠读取；原缓存已保留，可使用手动导入。",
            )
        })?;

    if !parsed_profile.p.eq_ignore_ascii_case("PC") {
        return Err(AppError::invalid_input(format!(
            "该档案平台为 {}，首版仅支持 PC 正常排位查询。",
            parsed_profile.p
        )));
    }

    let rank = format_als_rank(&parsed_profile.r, parsed_profile.d, parsed_profile.x);
    let current_rp = extract_br_rank_rp(&doc).or_else(|| extract_rp_from_meta(&doc));
    let (account_level, prestige_level) = extract_account_level(&doc);
    let equipped_trackers = extract_equipped_trackers(&doc);
    let current_legend = if parsed_profile.l.trim().is_empty() {
        None
    } else {
        Some(parsed_profile.l.trim().to_string())
    };

    let history = parse_als_match_history(&doc);
    let squad_status = parse_als_squad_status(&doc);

    let cards = history.cards();
    let metrics = compute_window_metrics(cards, current_rp, Some(DEFAULT_RECENT_WINDOW));
    let metrics_all = compute_window_metrics(cards, current_rp, None);

    let mut warnings = Vec::new();
    if let Some(gap) = &metrics.rp_gap_warning {
        warnings.push(gap.clone());
    }
    if matches!(history, History::Unavailable { .. }) {
        warnings.push(
            "档案已实时读取；逐局排位卡在原站由浏览器脚本动态加载，可使用“打开原站 → 复制可见战绩 → 粘贴导入”补齐逐局明细。"
                .into(),
        );
    }

    let profile_key = parsed_profile.u.trim().to_string();
    let history_url =
        format!("https://apexlegendsstatus.com/profile/uid/PC/{profile_key}#S-match-history");
    let squad_url = format!("https://apexlegendsstatus.com/profile/uid/PC/{profile_key}#S-squad");

    let evidence = vec![
        EvidenceItem {
            module: "profile".into(),
            source: SourceId::ApexLegendsStatus,
            source_label: "Apex Legends Status（公开静态页）".into(),
            source_url: Some(source_url.to_string()),
            fetched_at_utc: Some(fetched_at_utc.to_string()),
            observed_date_beijing: None,
            cached_at_utc: None,
            acquisition: "live_html_ssr".into(),
            stale: false,
        },
        EvidenceItem {
            module: "history".into(),
            source: SourceId::ApexLegendsStatus,
            source_label: "Apex Legends Status（Match history）".into(),
            source_url: Some(history_url),
            fetched_at_utc: Some(fetched_at_utc.to_string()),
            observed_date_beijing: None,
            cached_at_utc: None,
            acquisition: if matches!(history, History::Recorded { .. }) {
                "live_html_ssr".into()
            } else {
                "unavailable_lazy_loaded".into()
            },
            stale: false,
        },
        EvidenceItem {
            module: "squad".into(),
            source: SourceId::ApexLegendsStatus,
            source_label: "Apex Legends Status（Squad）".into(),
            source_url: Some(squad_url),
            fetched_at_utc: Some(fetched_at_utc.to_string()),
            observed_date_beijing: None,
            cached_at_utc: None,
            acquisition: "live_html_ssr".into(),
            stale: false,
        },
    ];

    Ok(Snapshot {
        schema_version: SCHEMA_VERSION,
        request_id: req.request_id.clone(),
        namespace: DataNamespace::Live,
        player: PlayerRef {
            source: SourceId::ApexLegendsStatus,
            platform: Platform::Pc,
            profile_key,
            display_name: parsed_profile.n.trim().to_string(),
            // ALS profile_key is NOT automatically a verified EA UID unless cross-checked.
            verified_uid: None,
        },
        season: None,
        split: None,
        rank,
        current_rp,
        current_legend,
        avatar_url: None,
        club_tag: None,
        rank_img_url: None,
        rank_top_percent: None,
        rank_global_pos: None,
        rank_global_percent: None,
        ladder_pos: None,
        legend_banner_url: None,
        legend_icon_url: None,
        account_level,
        prestige_level,
        level_progress_pct: None,
        realtime: None,
        ban_status: None,
        cosmetics: None,
        account_badges: Vec::new(),
        legend_badges: Vec::new(),
        equipped_trackers,
        all_legends: Vec::new(),
        career_totals: None,
        ranked_overview: None,
        grind_sessions: Vec::new(),
        ranked_legends: Vec::new(),
        party_breakdown: Vec::new(),
        split_finishes: Vec::new(),
        live_squad: None,
        observed_teammates: Vec::new(),
        apex_ranked_slug: None,
        history,
        squad_status,
        metrics,
        metrics_all,
        evidence,
        warnings,
    })
}

fn format_als_rank(rank_name: &str, div: i32, ladder_pos: i32) -> Option<String> {
    let trimmed = rank_name.trim();
    if trimmed.is_empty() {
        return None;
    }
    let roman = match div {
        1 => "I",
        2 => "II",
        3 => "III",
        4 => "IV",
        _ => "",
    };
    let zh = match trimmed.to_ascii_lowercase().as_str() {
        "rookie" => "菜鸟",
        "bronze" => "青铜",
        "silver" => "白银",
        "gold" => "黄金",
        "platinum" => "白金",
        "diamond" => "钻石",
        "master" => return Some("大师".into()),
        "apex predator" => {
            if ladder_pos > 0 {
                return Some(format!("Apex 猎杀者 #{ladder_pos}"));
            }
            return Some("Apex 猎杀者".into());
        }
        "unranked" | "no game this split" => return Some("未定级".into()),
        _ => return Some(trimmed.to_string()),
    };
    if roman.is_empty() {
        Some(zh.to_string())
    } else {
        Some(format!("{zh} {roman}"))
    }
}

fn extract_br_rank_rp(doc: &Html) -> Option<u32> {
    let stat_sel = Selector::parse(".v2-sb-stat__info").unwrap();
    let label_sel = Selector::parse(".v2-sb-stat__label").unwrap();
    let val_sel = Selector::parse(".v2-sb-stat__value").unwrap();

    for info in doc.select(&stat_sel) {
        let label_text: String = info
            .select(&label_sel)
            .next()
            .map(|el| el.text().collect())
            .unwrap_or_default();
        if label_text.trim().eq_ignore_ascii_case("BR Rank") {
            if let Some(val_el) = info.select(&val_sel).next() {
                let raw: String = val_el.text().collect();
                if let Some(n) = parse_leading_number(&raw) {
                    return Some(n);
                }
            }
        }
    }
    None
}

fn extract_account_level(doc: &Html) -> (Option<u32>, Option<u32>) {
    let stat_sel = Selector::parse(".v2-sb-stat__info").unwrap();
    let label_sel = Selector::parse(".v2-sb-stat__label").unwrap();
    let val_sel = Selector::parse(".v2-sb-stat__value").unwrap();
    let pill_sel = Selector::parse(".v2-sb-stat__pill--prestige").unwrap();

    for info in doc.select(&stat_sel) {
        let label_text: String = info
            .select(&label_sel)
            .next()
            .map(|el| el.text().collect())
            .unwrap_or_default();
        if label_text.trim().eq_ignore_ascii_case("Level") {
            let level = info
                .select(&val_sel)
                .next()
                .and_then(|el| parse_leading_number(&el.text().collect::<String>()));
            let prestige = info
                .select(&pill_sel)
                .next()
                .and_then(|el| parse_leading_number(&el.text().collect::<String>()));
            return (level, prestige);
        }
    }
    (None, None)
}

/// Extracts up to 3 profile-level equipped trackers on the currently selected legend.
/// Strictly displayed as profile cosmetics/trackers; NEVER mixed into per-match metrics.
fn extract_equipped_trackers(doc: &Html) -> Vec<EquippedTracker> {
    let stat_sel = Selector::parse(".v2-selected .v2-stat").unwrap();
    let label_sel = Selector::parse(".v2-stat__label").unwrap();
    let val_sel = Selector::parse(".amount__total").unwrap();

    let mut out = Vec::new();
    for stat in doc.select(&stat_sel).take(3) {
        let label = stat
            .select(&label_sel)
            .next()
            .map(|el| el.text().collect::<String>().trim().to_string())
            .unwrap_or_default();
        let value = stat
            .select(&val_sel)
            .next()
            .map(|el| el.text().collect::<String>().trim().to_string())
            .unwrap_or_default();
        if !label.is_empty() && !value.is_empty() {
            out.push(EquippedTracker {
                label,
                value,
                top_percent: None,
                rank_pos: None,
            });
        }
    }
    out
}

fn extract_rp_from_meta(doc: &Html) -> Option<u32> {
    let meta_sel = Selector::parse("meta[name='description']").unwrap();
    let content = doc
        .select(&meta_sel)
        .next()
        .and_then(|el| el.value().attr("content"))?;
    let rp_idx = content.find(" RP)")?;
    let before = &content[..rp_idx];
    let open = before.rfind('(')?;
    parse_leading_number(&before[open + 1..])
}

fn parse_leading_number(raw: &str) -> Option<u32> {
    let digits: String = raw
        .chars()
        .skip_while(|c| !c.is_ascii_digit())
        .take_while(|c| c.is_ascii_digit() || *c == ',')
        .filter(char::is_ascii_digit)
        .collect();
    if digits.is_empty() {
        None
    } else {
        digits.parse::<u32>().ok()
    }
}

/// Parses ALS match history strictly inside `#match-history` / `#MMv2Data`.
/// Never pulls session summary deltas, top counters, weapon damage, or career totals.
pub fn parse_als_match_history(doc: &Html) -> History {
    let mh_sel = Selector::parse("#MMv2Data").unwrap();
    let Some(container) = doc.select(&mh_sel).next() else {
        return History::Unavailable {
            reason_code: HistoryUnavailableReason::SourceChanged,
            message: "未在页面中找到逐局记录区域，网页结构可能已调整。".into(),
        };
    };

    let loading_sel = Selector::parse(".loading-indicator").unwrap();
    let game_sel = Selector::parse(".v2-mh-session .v2-mh-session__game").unwrap();
    let games: Vec<ElementRef<'_>> = container.select(&game_sel).collect();

    if games.is_empty() {
        if container.select(&loading_sel).next().is_some() {
            return History::Unavailable {
                reason_code: HistoryUnavailableReason::LazyLoaded,
                message: "已读取档案，来源暂未在初始页面提供逐局数据（需浏览器脚本加载）。".into(),
            };
        }
        let text_lower = container
            .text()
            .collect::<Vec<_>>()
            .join(" ")
            .to_ascii_lowercase();
        if text_lower.contains("no match")
            || text_lower.contains("no games recorded")
            || text_lower.contains("no ranked games")
        {
            return History::EmptySplit {
                reason: "来源提示当前赛段暂无已记录排位对局。".into(),
            };
        }
        return History::Unavailable {
            reason_code: HistoryUnavailableReason::LazyLoaded,
            message: "已读取档案，但逐局记录区域为空或未完成加载。".into(),
        };
    }

    let mut cards = Vec::new();
    for game in games {
        if let Some(card) = parse_single_als_game_card(game, (cards.len() + 1) as u32) {
            cards.push(card);
        }
    }

    if cards.is_empty() {
        return History::Unavailable {
            reason_code: HistoryUnavailableReason::SourceChanged,
            message: "页面存在对局卡片，但未识别出带 BR▲/BR▼ 分差与赛后 RP 的排位记录。".into(),
        };
    }

    History::Recorded {
        cards,
        page_totals: None,
    }
}

fn parse_single_als_game_card(el: ElementRef<'_>, display_order: u32) -> Option<RankedCard> {
    // Collect normalized non-empty lines strictly within this single game card.
    let lines: Vec<String> = el
        .text()
        .map(|t| t.trim())
        .filter(|t| !t.is_empty())
        .map(ToString::to_string)
        .collect();

    let mut rp_delta: Option<i32> = None;
    let mut rp_after: Option<u32> = None;
    let mut duration_s: Option<u32> = None;
    let mut legend: Option<String> = None;
    let mut damage: Option<u32> = None;
    let mut kills: Option<u32> = None;
    let mut weapon_damage_notes: Vec<WeaponDamageNote> = Vec::new();

    // First look for explicit .v2-mh-game__legend if present
    let leg_sel = Selector::parse(".v2-mh-game__legend, .legend-name").unwrap();
    if let Some(l_el) = el.select(&leg_sel).next() {
        let l_txt: String = l_el.text().collect();
        if !l_txt.trim().is_empty() {
            legend = Some(l_txt.trim().to_string());
        }
    }

    let mut i = 0;
    while i < lines.len() {
        let line = &lines[i];
        if let Some(delta) = parse_br_rp_delta(line) {
            rp_delta = Some(delta);
        } else if let Some(after) = parse_rp_after_line(line) {
            rp_after = Some(after);
        } else if let Some(dur) = parse_duration_line(line) {
            duration_s = Some(dur);
        } else if is_standalone_damage_label(line) {
            if let Some(next) = lines.get(i + 1).and_then(|s| parse_exact_u32(s)) {
                damage = Some(next);
                i += 1;
            }
        } else if is_standalone_kills_label(line) {
            if let Some(next) = lines.get(i + 1).and_then(|s| parse_exact_u32(s)) {
                kills = Some(next);
                i += 1;
            }
        } else if is_weapon_damage_label(line) {
            if let Some(next) = lines.get(i + 1).and_then(|s| parse_exact_u32(s)) {
                weapon_damage_notes.push(WeaponDamageNote {
                    label: line.clone(),
                    value: next,
                });
                i += 1;
            }
        }
        i += 1;
    }

    // Strict filter: requires both BR▲/BR▼ delta AND post-match RP inside this single card.
    let (Some(delta), Some(after)) = (rp_delta, rp_after) else {
        return None;
    };

    Some(RankedCard {
        source_match_id: el
            .value()
            .attr("data-match-id")
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string),
        display_order,
        ended_at_utc: el
            .value()
            .attr("data-ended-utc")
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string),
        observed_label: None,
        duration_s,
        map: None,
        legend,
        legend_icon_url: None,
        party: None,
        rp_delta: delta,
        rp_after: Some(after),
        damage,
        kills,
        wins: None,
        weapon_damage_notes,
        teammates: Teammates::Unknown,
        origin: CardOrigin::LiveAls,
    })
}

fn parse_als_squad_status(doc: &Html) -> SquadStatus {
    let squad_sel = Selector::parse("#squadData").unwrap();
    let Some(el) = doc.select(&squad_sel).next() else {
        return SquadStatus::Unknown;
    };
    let loading_sel = Selector::parse(".loading-indicator").unwrap();
    if el.select(&loading_sel).next().is_some() {
        return SquadStatus::Unavailable;
    }
    let txt = el.text().collect::<Vec<_>>().join(" ").to_ascii_lowercase();
    if txt.contains("hidden") || txt.contains("private") {
        SquadStatus::Hidden
    } else if txt.contains("no record") || txt.contains("no games") {
        SquadStatus::NoRecords
    } else {
        SquadStatus::Unavailable
    }
}

pub fn parse_br_rp_delta(line: &str) -> Option<i32> {
    let compact: String = line.chars().filter(|c| !c.is_whitespace()).collect();
    if let Some(rest) = compact
        .strip_prefix("BR▲")
        .or_else(|| compact.strip_prefix("BR+"))
    {
        let digits: String = rest.replace(',', "");
        return digits.parse::<i32>().ok();
    }
    if let Some(rest) = compact
        .strip_prefix("BR▼")
        .or_else(|| compact.strip_prefix("BR-"))
        .or_else(|| compact.strip_prefix("BR−"))
    {
        let digits: String = rest.replace(',', "");
        let v = digits.parse::<i32>().ok()?;
        return Some(-v.abs());
    }
    None
}

pub fn parse_rp_after_line(line: &str) -> Option<u32> {
    let trimmed = line.trim();
    let upper = trimmed.to_ascii_uppercase();
    if !upper.ends_with("RP") {
        return None;
    }
    let num_part = trimmed[..trimmed.len() - 2].trim();
    if num_part.is_empty()
        || num_part.starts_with('+')
        || num_part.starts_with('-')
        || num_part.starts_with('−')
    {
        return None;
    }
    parse_exact_u32(num_part)
}

pub fn parse_duration_line(line: &str) -> Option<u32> {
    let trimmed = line.trim();
    let rest = trimmed
        .strip_prefix("Lasted")
        .or_else(|| trimmed.strip_prefix("lasted"))
        .or_else(|| trimmed.strip_prefix("时长"))?
        .trim();

    let mut total: u64 = 0;
    let mut matched = false;
    for token in rest.split_whitespace() {
        let low = token.to_ascii_lowercase();
        if let Some(h) = low.strip_suffix('h') {
            let v: u64 = h.parse().ok()?;
            total = total.checked_add(v.checked_mul(3600)?)?;
            matched = true;
        } else if let Some(m) = low.strip_suffix('m') {
            let v: u64 = m.parse().ok()?;
            total = total.checked_add(v.checked_mul(60)?)?;
            matched = true;
        } else {
            let s = low.strip_suffix('s')?;
            let v: u64 = s.parse().ok()?;
            total = total.checked_add(v)?;
            matched = true;
        }
    }
    if matched && total <= 7200 {
        u32::try_from(total).ok()
    } else {
        None
    }
}

pub fn parse_exact_u32(raw: &str) -> Option<u32> {
    let cleaned = raw.trim().replace(',', "");
    if cleaned.is_empty() || !cleaned.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    cleaned.parse::<u32>().ok()
}

pub fn is_standalone_damage_label(line: &str) -> bool {
    let t = line.trim();
    t.eq_ignore_ascii_case("damage") || t == "伤害" || t == "总伤害"
}

pub fn is_standalone_kills_label(line: &str) -> bool {
    let t = line.trim();
    t.eq_ignore_ascii_case("kills") || t == "击杀"
}

/// Identifies weapon-specific or cumulative damage labels that MUST NOT populate per-match `damage`.
pub fn is_weapon_damage_label(line: &str) -> bool {
    let low = line.trim().to_ascii_lowercase();
    if low == "damage" || low == "br damage" || low.contains("career") || low.contains("season") {
        return false;
    }
    low.ends_with(" damage")
}

pub fn is_cumulative_rejected_label(line: &str) -> bool {
    let low = line.trim().to_ascii_lowercase();
    low == "br damage"
        || low.contains("career kills")
        || low.contains("career damage")
        || low.contains("season ")
        || low.contains("total damage")
}
