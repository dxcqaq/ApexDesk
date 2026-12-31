use std::sync::OnceLock;

use chrono::Utc;
use scraper::{ElementRef, Html, Selector};
use serde::Deserialize;

use crate::domain::{
    encode_path_segment, format_rank_zh, CardOrigin, DataNamespace, EquippedTracker, EvidenceItem,
    History, HistoryUnavailableReason, LookupKind, LookupRequest, Platform, PlayerRef, RankedCard,
    Snapshot, SourceId, SquadStatus, Teammates, WeaponDamageNote, SCHEMA_VERSION,
};
use crate::error::{AppError, ErrorCode};
use crate::metrics::{compute_window_metrics, DEFAULT_RECENT_WINDOW};
use crate::providers::{HttpResponse, HttpTransport};

struct AlsSelectors {
    profile_script: Selector,
    sb_stat_info: Selector,
    sb_stat_label: Selector,
    sb_stat_value: Selector,
    sb_stat_prestige: Selector,
    selected_stat: Selector,
    stat_label: Selector,
    amount_total: Selector,
    meta_desc: Selector,
    mmv2_data: Selector,
    loading_indicator: Selector,
    mh_game: Selector,
    mh_legend: Selector,
    squad_data: Selector,
}

static ALS_SELECTORS: OnceLock<AlsSelectors> = OnceLock::new();

fn selectors() -> &'static AlsSelectors {
    ALS_SELECTORS.get_or_init(|| AlsSelectors {
        profile_script: Selector::parse("script#alsRecentProfile").unwrap(),
        sb_stat_info: Selector::parse(".v2-sb-stat__info").unwrap(),
        sb_stat_label: Selector::parse(".v2-sb-stat__label").unwrap(),
        sb_stat_value: Selector::parse(".v2-sb-stat__value").unwrap(),
        sb_stat_prestige: Selector::parse(".v2-sb-stat__pill--prestige").unwrap(),
        selected_stat: Selector::parse(".v2-selected .v2-stat").unwrap(),
        stat_label: Selector::parse(".v2-stat__label").unwrap(),
        amount_total: Selector::parse(".amount__total").unwrap(),
        meta_desc: Selector::parse("meta[name='description']").unwrap(),
        mmv2_data: Selector::parse("#MMv2Data").unwrap(),
        loading_indicator: Selector::parse(".loading-indicator").unwrap(),
        mh_game: Selector::parse(".v2-mh-session .v2-mh-session__game").unwrap(),
        mh_legend: Selector::parse(".v2-mh-game__legend, .legend-name").unwrap(),
        squad_data: Selector::parse("#squadData").unwrap(),
    })
}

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
            return Err(AppError::not_found(format!(
                "未在 Apex Legends Status 找到该 {} 玩家，请核对编号、平台或资料可见性。",
                req.platform.as_str()
            )));
        }
        s if s >= 500 => {
            return Err(AppError::new(
                ErrorCode::SourceChanged,
                format!("Apex Legends Status 暂时返回服务端异常（HTTP {s}），请稍后重试。"),
            ));
        }
        _ => {}
    }

    parse_als_html(&resp.body, req, source_url, fetched_at_utc)
}

pub(crate) fn contains_ascii_icase(haystack: &str, needle_lower: &str) -> bool {
    let needle = needle_lower.as_bytes();
    let Some(&first) = needle.first() else {
        return true;
    };
    haystack
        .as_bytes()
        .windows(needle.len())
        .any(|w| w[0].eq_ignore_ascii_case(&first) && w.eq_ignore_ascii_case(needle))
}

fn is_verification_interstitial_icase(html: &str) -> bool {
    contains_ascii_icase(html, "<title>just a moment")
        || contains_ascii_icase(html, "attention required! | cloudflare")
        || contains_ascii_icase(html, "verify you are human")
        || contains_ascii_icase(html, "checking your browser before accessing")
        || contains_ascii_icase(html, "id=\"challenge-form\"")
        || contains_ascii_icase(html, "cf-turnstile")
        || contains_ascii_icase(html, "cf-browser-verification")
}

pub fn parse_als_html(
    html: &str,
    req: &LookupRequest,
    source_url: &str,
    fetched_at_utc: &str,
) -> Result<Snapshot, AppError> {
    if is_verification_interstitial_icase(html) {
        return Err(AppError::new(
            ErrorCode::VerificationRequired,
            "Apex Legends Status 返回人机验证页面，程序不会绕过验证；请打开原站查看或使用手动粘贴导入。",
        ));
    }

    if contains_ascii_icase(html, "player not found")
        || contains_ascii_icase(html, "could not find this player")
    {
        return Err(AppError::not_found(
            "来源明确提示未找到该玩家，请核对 EA ID、数字编号或平台。",
        ));
    }
    if contains_ascii_icase(html, "sign in to view")
        || contains_ascii_icase(html, "please log in to continue")
    {
        return Err(AppError::new(
            ErrorCode::VerificationRequired,
            "来源要求登录后查看，本应用不代登账号；请打开原站查看。",
        ));
    }

    let sel = selectors();
    let doc = Html::parse_document(html);
    let Some(script_el) = doc.select(&sel.profile_script).next() else {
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

    let resolved_platform = if parsed_profile.p.trim().is_empty() {
        req.platform
    } else {
        Platform::from_str_loose(&parsed_profile.p)
    };
    let plat_str = resolved_platform.as_str();

    let rank = format_rank_zh(&parsed_profile.r, parsed_profile.d, parsed_profile.x);
    let (sidebar_rp, account_level, prestige_level) = extract_sidebar_stats(&doc);
    let current_rp = sidebar_rp.or_else(|| extract_rp_from_meta(&doc));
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
    let history_url = format!(
        "https://apexlegendsstatus.com/profile/uid/{plat_str}/{profile_key}#S-match-history"
    );
    let squad_url =
        format!("https://apexlegendsstatus.com/profile/uid/{plat_str}/{profile_key}#S-squad");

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
            platform: resolved_platform,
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

fn extract_sidebar_stats(doc: &Html) -> (Option<u32>, Option<u32>, Option<u32>) {
    let sel = selectors();
    let mut br_rank_rp = None;
    let mut account_level = None;
    let mut prestige_level = None;

    for info in doc.select(&sel.sb_stat_info) {
        let label_text: String = info
            .select(&sel.sb_stat_label)
            .next()
            .map(|el| el.text().collect())
            .unwrap_or_default();
        let trimmed = label_text.trim();
        if br_rank_rp.is_none() && trimmed.eq_ignore_ascii_case("BR Rank") {
            if let Some(val_el) = info.select(&sel.sb_stat_value).next() {
                let raw: String = val_el.text().collect();
                br_rank_rp = parse_leading_number(&raw);
            }
        } else if account_level.is_none() && trimmed.eq_ignore_ascii_case("Level") {
            account_level = info
                .select(&sel.sb_stat_value)
                .next()
                .and_then(|el| parse_leading_number(&el.text().collect::<String>()));
            prestige_level = info
                .select(&sel.sb_stat_prestige)
                .next()
                .and_then(|el| parse_leading_number(&el.text().collect::<String>()));
        }
        if br_rank_rp.is_some() && account_level.is_some() {
            break;
        }
    }

    (br_rank_rp, account_level, prestige_level)
}

/// Extracts up to 3 profile-level equipped trackers on the currently selected legend.
/// Strictly displayed as profile cosmetics/trackers; NEVER mixed into per-match metrics.
fn extract_equipped_trackers(doc: &Html) -> Vec<EquippedTracker> {
    let sel = selectors();
    let mut out = Vec::new();
    for stat in doc.select(&sel.selected_stat).take(3) {
        let label = stat
            .select(&sel.stat_label)
            .next()
            .map(|el| el.text().collect::<String>().trim().to_string())
            .unwrap_or_default();
        let value = stat
            .select(&sel.amount_total)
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
    let sel = selectors();
    let content = doc
        .select(&sel.meta_desc)
        .next()
        .and_then(|el| el.value().attr("content"))?;
    let rp_idx = content.find(" RP)")?;
    let before = &content[..rp_idx];
    let open = before.rfind('(')?;
    parse_leading_number(&before[open + 1..])
}

fn parse_leading_number(raw: &str) -> Option<u32> {
    let mut acc: u32 = 0;
    let mut has_digit = false;
    for b in raw.bytes() {
        if b.is_ascii_digit() {
            has_digit = true;
            acc = acc.checked_mul(10)?.checked_add(u32::from(b - b'0'))?;
        } else if has_digit && b != b',' {
            break;
        }
    }
    has_digit.then_some(acc)
}

/// Parses ALS match history strictly inside `#match-history` / `#MMv2Data`.
/// Never pulls session summary deltas, top counters, weapon damage, or career totals.
pub fn parse_als_match_history(doc: &Html) -> History {
    let sel = selectors();
    let Some(container) = doc.select(&sel.mmv2_data).next() else {
        return History::Unavailable {
            reason_code: HistoryUnavailableReason::SourceChanged,
            message: "未在页面中找到逐局记录区域，网页结构可能已调整。".into(),
        };
    };

    let mut games = container.select(&sel.mh_game).peekable();

    if games.peek().is_none() {
        if container.select(&sel.loading_indicator).next().is_some() {
            return History::Unavailable {
                reason_code: HistoryUnavailableReason::LazyLoaded,
                message: "已读取档案，来源暂未在初始页面提供逐局数据（需浏览器脚本加载）。".into(),
            };
        }
        let text = container.text().collect::<Vec<_>>().join(" ");
        if contains_ascii_icase(&text, "no match")
            || contains_ascii_icase(&text, "no games recorded")
            || contains_ascii_icase(&text, "no ranked games")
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
    let lines: Vec<&str> = el.text().map(str::trim).filter(|t| !t.is_empty()).collect();

    let mut rp_delta: Option<i32> = None;
    let mut rp_after: Option<u32> = None;
    let mut duration_s: Option<u32> = None;
    let mut legend: Option<String> = None;
    let mut damage: Option<u32> = None;
    let mut kills: Option<u32> = None;
    let mut weapon_damage_notes: Vec<WeaponDamageNote> = Vec::new();

    // First look for explicit .v2-mh-game__legend if present
    let sel = selectors();
    if let Some(l_el) = el.select(&sel.mh_legend).next() {
        let l_txt: String = l_el.text().collect();
        if !l_txt.trim().is_empty() {
            legend = Some(l_txt.trim().to_string());
        }
    }

    let mut i = 0;
    while i < lines.len() {
        let line = lines[i];
        if let Some(delta) = parse_br_rp_delta(line) {
            rp_delta = Some(delta);
        } else if let Some(after) = parse_rp_after_line(line) {
            rp_after = Some(after);
        } else if let Some(dur) = parse_duration_line(line) {
            duration_s = Some(dur);
        } else if is_standalone_damage_label(line) {
            if let Some(next) = lines.get(i + 1).copied().and_then(parse_exact_u32) {
                damage = Some(next);
                i += 1;
            }
        } else if is_standalone_kills_label(line) {
            if let Some(next) = lines.get(i + 1).copied().and_then(parse_exact_u32) {
                kills = Some(next);
                i += 1;
            }
        } else if is_weapon_damage_label(line) {
            if let Some(next) = lines.get(i + 1).copied().and_then(parse_exact_u32) {
                weapon_damage_notes.push(WeaponDamageNote {
                    label: line.to_string(),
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
    let sel = selectors();
    let Some(el) = doc.select(&sel.squad_data).next() else {
        return SquadStatus::Unknown;
    };
    if el.select(&sel.loading_indicator).next().is_some() {
        return SquadStatus::Unavailable;
    }
    let txt = el.text().collect::<Vec<_>>().join(" ");
    if contains_ascii_icase(&txt, "hidden") || contains_ascii_icase(&txt, "private") {
        SquadStatus::Hidden
    } else if contains_ascii_icase(&txt, "no record") || contains_ascii_icase(&txt, "no games") {
        SquadStatus::NoRecords
    } else {
        SquadStatus::Unavailable
    }
}

pub fn parse_br_rp_delta(line: &str) -> Option<i32> {
    let mut chars = line.chars().filter(|c| !c.is_whitespace());
    if chars.next() != Some('B') || chars.next() != Some('R') {
        return None;
    }
    let negative = match chars.next()? {
        '▲' | '+' => false,
        '▼' | '-' | '−' => true,
        _ => return None,
    };

    let mut acc: i32 = 0;
    let mut has_digit = false;
    for c in chars {
        if c == ',' {
            continue;
        }
        let d = c.to_digit(10)?;
        has_digit = true;
        acc = acc.checked_mul(10)?.checked_add(d as i32)?;
    }
    if !has_digit {
        return None;
    }
    if negative {
        acc.checked_neg()
    } else {
        Some(acc)
    }
}

pub fn parse_rp_after_line(line: &str) -> Option<u32> {
    let trimmed = line.trim();
    if trimmed.len() < 2 {
        return None;
    }
    let split_at = trimmed.len() - 2;
    if !trimmed.is_char_boundary(split_at) || !trimmed[split_at..].eq_ignore_ascii_case("RP") {
        return None;
    }
    let num_part = trimmed[..split_at].trim();
    if num_part.is_empty() || num_part.starts_with(['+', '-', '−']) {
        return None;
    }
    parse_exact_u32(num_part)
}

pub fn parse_duration_line(line: &str) -> Option<u32> {
    let trimmed = line.trim();
    let rest = if trimmed.len() >= 6
        && trimmed.is_char_boundary(6)
        && trimmed[..6].eq_ignore_ascii_case("lasted")
    {
        &trimmed[6..]
    } else {
        trimmed.strip_prefix("时长")?
    }
    .trim();

    let mut total: u64 = 0;
    let mut matched = false;
    for token in rest.split_whitespace() {
        let (&unit, num_bytes) = token.as_bytes().split_last()?;
        let mult: u64 = match unit.to_ascii_lowercase() {
            b'h' => 3600,
            b'm' => 60,
            b's' => 1,
            _ => return None,
        };
        let num_str = std::str::from_utf8(num_bytes).ok()?;
        let v: u64 = num_str.parse().ok()?;
        total = total.checked_add(v.checked_mul(mult)?)?;
        matched = true;
    }
    if matched && total <= 7200 {
        u32::try_from(total).ok()
    } else {
        None
    }
}

pub fn parse_exact_u32(raw: &str) -> Option<u32> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let mut acc: u32 = 0;
    let mut has_digit = false;
    for b in trimmed.bytes() {
        if b == b',' {
            continue;
        }
        if !b.is_ascii_digit() {
            return None;
        }
        has_digit = true;
        acc = acc.checked_mul(10)?.checked_add(u32::from(b - b'0'))?;
    }
    has_digit.then_some(acc)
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
    let t = line.trim();
    if t.eq_ignore_ascii_case("damage")
        || t.eq_ignore_ascii_case("br damage")
        || contains_ascii_icase(t, "career")
        || contains_ascii_icase(t, "season")
    {
        return false;
    }
    let suffix = " damage";
    t.len() >= suffix.len()
        && t.is_char_boundary(t.len() - suffix.len())
        && t[t.len() - suffix.len()..].eq_ignore_ascii_case(suffix)
}

pub fn is_cumulative_rejected_label(line: &str) -> bool {
    let t = line.trim();
    t.eq_ignore_ascii_case("br damage")
        || contains_ascii_icase(t, "career kills")
        || contains_ascii_icase(t, "career damage")
        || contains_ascii_icase(t, "season ")
        || contains_ascii_icase(t, "total damage")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::DataMode;

    #[test]
    fn parse_br_rp_delta_rejects_i32_min_overflow_and_double_signs() {
        assert_eq!(parse_br_rp_delta("BR▲349"), Some(349));
        assert_eq!(parse_br_rp_delta("BR▼31"), Some(-31));
        assert_eq!(parse_br_rp_delta("BR▼1,234"), Some(-1234));
        assert_eq!(parse_br_rp_delta("BR▼0"), Some(0));
        assert_eq!(parse_br_rp_delta("BR▼2147483647"), Some(-2147483647));
        // Previously triggered i32::MIN.abs() overflow panic
        assert_eq!(parse_br_rp_delta("BR▼-2147483648"), None);
        assert_eq!(parse_br_rp_delta("BR▼2147483648"), None);
        assert_eq!(parse_br_rp_delta("BR--2147483648"), None);
        assert_eq!(parse_br_rp_delta("BR▲+50"), None);
        assert_eq!(parse_br_rp_delta("BR▼-50"), None);
    }

    #[test]
    fn parse_duration_line_handles_case_insensitive_lasted_and_cjk() {
        assert_eq!(parse_duration_line("LASTED 20m 48s"), Some(1248));
        assert_eq!(parse_duration_line("LaStEd 1h 2m 3s"), Some(3723));
        assert_eq!(parse_duration_line("lasted 5m"), Some(300));
        assert_eq!(parse_duration_line("时长 10m 5s"), Some(605));
    }

    #[test]
    fn parse_als_html_respects_console_platform() {
        let html = r#"
        <html><body>
          <script id="alsRecentProfile">{"u":"100001","p":"PS4","n":"ConsoleAce","l":"Wraith","r":"Diamond","d":2,"x":-1}</script>
          <div class="v2-sb-stat__info">
            <span class="v2-sb-stat__label">BR Rank</span>
            <span class="v2-sb-stat__value">14,500</span>
          </div>
          <div class="v2-sb-stat__info">
            <span class="v2-sb-stat__label">Level</span>
            <span class="v2-sb-stat__value">220</span>
            <span class="v2-sb-stat__pill--prestige">1</span>
          </div>
          <div id="MMv2Data"><div class="loading-indicator"></div></div>
        </body></html>"#;
        let req = LookupRequest {
            request_id: "r-ps4".into(),
            query: "100001".into(),
            kind: LookupKind::AlsProfileKey,
            platform: Platform::Ps4,
            mode: DataMode::Live,
            refresh: true,
        };
        let snap = parse_als_html(
            html,
            &req,
            "https://apexlegendsstatus.com/profile/uid/PS4/100001",
            "2026-12-31T10:00:00Z",
        )
        .unwrap();
        assert_eq!(snap.player.platform, Platform::Ps4);
        assert_eq!(snap.current_rp, Some(14500));
        assert_eq!(snap.account_level, Some(220));
        assert_eq!(snap.prestige_level, Some(1));
        assert_eq!(snap.rank.as_deref(), Some("钻石 II"));
    }

    #[test]
    fn zero_alloc_helpers_handle_unicode_and_edge_cases() {
        assert!(contains_ascii_icase(
            "<div>Player Not Found</div>",
            "player not found"
        ));
        assert!(!contains_ascii_icase("中文玩家", "player not found"));
        assert_eq!(parse_rp_after_line("12,264 rp"), Some(12264));
        assert_eq!(parse_rp_after_line("+50 RP"), None);
        assert_eq!(parse_rp_after_line("中文"), None);
        assert_eq!(parse_exact_u32("1,481"), Some(1481));
        assert_eq!(parse_exact_u32(",,,"), None);
        assert!(is_weapon_damage_label("Volt SMG Damage"));
        assert!(!is_weapon_damage_label("BR Damage"));
        assert!(!is_weapon_damage_label("伤害damage"));
        assert!(is_cumulative_rejected_label("Career Kills"));
        assert!(is_cumulative_rejected_label("Season 22 Wins"));
        assert!(!is_cumulative_rejected_label("Damage"));
    }
}
