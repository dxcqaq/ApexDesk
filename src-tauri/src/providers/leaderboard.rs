use std::sync::OnceLock;

use chrono::Utc;
use scraper::{ElementRef, Html, Selector};
use serde_json::Value;
use url::Url;

use crate::domain::{
    ascii_fast_eq_icase, encode_path_segment, is_allowed_media_url, validate_apexranked_slug,
    CardOrigin, DataNamespace, EvidenceItem, GrindSession, History, LeaderboardEntry,
    LeaderboardPage, LiveLobbiesSnapshot, LiveLobby, LiveSquadMatch, LobbyMember, PartyStat,
    Platform, PlayerRef, RankedCard, RankedLegendStat, RankedOverview, RealtimePresence,
    SearchSuggestion, Snapshot, SourceId, SplitFinish, SquadStatus, Teammates, SCHEMA_VERSION,
};
use crate::error::{AppError, ErrorCode};
use crate::metrics::{compute_window_metrics, DEFAULT_RECENT_WINDOW};
use crate::providers::{is_verification_interstitial, HttpTransport};

pub const APEXRANKED_ORIGIN: &str = "https://apexranked.com";

struct LeaderboardSelectors {
    row: Selector,
    rank: Selector,
    name: Selector,
    tier: Selector,
    avatar: Selector,
    sub: Selector,
    party: Selector,
    last: Selector,
    rp: Selector,
    delta: Selector,
    status: Selector,
    hero_h1: Selector,
    hero_av: Selector,
    hero_meta_span: Selector,
    presence: Selector,
    games_tr: Selector,
    td: Selector,
    lg_name: Selector,
    lg_img: Selector,
    tele_card: Selector,
    tele_val: Selector,
    tele_child: Selector,
    cutoff_probe: Selector,
    sess_tr: Selector,
    legends_tr: Selector,
    party_tr: Selector,
    table: Selector,
    th: Selector,
    tbody_tr: Selector,
    tr: Selector,
    split_heading: Selector,
}

static LB_SELECTORS: OnceLock<LeaderboardSelectors> = OnceLock::new();

fn selectors() -> &'static LeaderboardSelectors {
    LB_SELECTORS.get_or_init(|| LeaderboardSelectors {
        row: Selector::parse("a.ar2-r").unwrap(),
        rank: Selector::parse(".ar2-r__n").unwrap(),
        name: Selector::parse(".ar2-r__nm b").unwrap(),
        tier: Selector::parse(".ar2-r__nm em").unwrap(),
        avatar: Selector::parse(".ar2-r__av img").unwrap(),
        sub: Selector::parse(".ar2-r__sub").unwrap(),
        party: Selector::parse(".ar2-party").unwrap(),
        last: Selector::parse(".ar2-last").unwrap(),
        rp: Selector::parse(".ar2-r__rp").unwrap(),
        delta: Selector::parse(".ar2-r__d").unwrap(),
        status: Selector::parse(".ar2-r__s em").unwrap(),
        hero_h1: Selector::parse(".pl2-hero__id h1, h1").unwrap(),
        hero_av: Selector::parse(".pl2-av img").unwrap(),
        hero_meta_span: Selector::parse(".pl2-hero__meta span").unwrap(),
        presence: Selector::parse(".pl2-presence").unwrap(),
        games_tr: Selector::parse("table.pl2-tbl--games tbody tr").unwrap(),
        td: Selector::parse("td").unwrap(),
        lg_name: Selector::parse(".pl2-lg__n").unwrap(),
        lg_img: Selector::parse(".pl2-lg__av img").unwrap(),
        tele_card: Selector::parse("div.ar2-tele__c").unwrap(),
        tele_val: Selector::parse(".ar2-tele__v, b, strong").unwrap(),
        tele_child: Selector::parse("span, em, div, p, small").unwrap(),
        cutoff_probe: Selector::parse(
            ".ar2-tele div, .ar2-tele span, .ar2-tele p, .ar2-tele small, .ar2-tele em, \
             .pl2-hero div, .pl2-hero span, .pl2-hero p, .pl2-hero small, .pl2-hero em, \
             p, small, em",
        )
        .unwrap(),
        sess_tr: Selector::parse("table.pl2-tbl--sess tbody tr").unwrap(),
        legends_tr: Selector::parse("table.pl2-tbl--legends tbody tr").unwrap(),
        party_tr: Selector::parse("table.pl2-tbl--party tbody tr").unwrap(),
        table: Selector::parse("table").unwrap(),
        th: Selector::parse("th").unwrap(),
        tbody_tr: Selector::parse("tbody tr").unwrap(),
        tr: Selector::parse("tr").unwrap(),
        split_heading: Selector::parse("h2, h3, h4, .pl2-sec__h").unwrap(),
    })
}

fn apexranked_platform_param(platform: Platform) -> Result<&'static str, AppError> {
    match platform {
        Platform::Pc => Ok("PC"),
        Platform::Ps4 => Ok("PS4"),
        Platform::X1 => Ok("X1"),
        Platform::Switch => Err(AppError::invalid_input(
            "ApexRanked 暂不支持 Switch 平台榜单与实时大厅，请切换至 PC / PS4 / X1。",
        )),
    }
}

pub async fn fetch_leaderboard_page(
    transport: &dyn HttpTransport,
    platform: Platform,
    page: u32,
) -> Result<LeaderboardPage, AppError> {
    let clamped_page = page.clamp(1, 15);
    let plat = apexranked_platform_param(platform)?;
    let url = if clamped_page == 1 {
        format!("{APEXRANKED_ORIGIN}/?platform={plat}")
    } else {
        format!("{APEXRANKED_ORIGIN}/?platform={plat}&page={clamped_page}")
    };

    let resp = transport.get(&url).await?;
    if resp.status == 429 {
        return Err(AppError::rate_limited(
            "猎杀榜来源限流，请稍后再试。",
            resp.retry_after_s,
        ));
    }
    if resp.status == 401 || resp.status == 403 || is_verification_interstitial(&resp.body) {
        return Err(AppError::new(
            ErrorCode::VerificationRequired,
            "猎杀榜来源返回安全验证或访问限制，请稍后重试或直接打开原站查看。",
        ));
    }
    if resp.status >= 400 {
        return Err(AppError::new(
            ErrorCode::SourceChanged,
            format!("获取猎杀排行榜失败（HTTP {}）。", resp.status),
        ));
    }
    let fetched_at = Utc::now().to_rfc3339();
    parse_apexranked_leaderboard_html(&resp.body, platform, clamped_page, &url, &fetched_at)
}

pub fn parse_apexranked_leaderboard_html(
    html: &str,
    platform: Platform,
    page: u32,
    source_url: &str,
    fetched_at_utc: &str,
) -> Result<LeaderboardPage, AppError> {
    let sel = selectors();
    let doc = Html::parse_document(html);

    let mut entries = Vec::new();
    for row in doc.select(&sel.row) {
        let Some(rank) = row
            .select(&sel.rank)
            .next()
            .and_then(|el| parse_u32_clean(&el.text().collect::<String>()))
        else {
            continue;
        };
        let Some(display_name) = row
            .select(&sel.name)
            .next()
            .map(|el| el.text().collect::<String>().trim().to_string())
            .filter(|s| !s.is_empty())
        else {
            continue;
        };
        let href = row.value().attr("href").unwrap_or_default().trim();
        let profile_slug = href.trim_start_matches('/').to_string();
        if profile_slug.is_empty() || profile_slug.contains('/') {
            continue;
        }

        let tier = row
            .select(&sel.tier)
            .next()
            .map(|el| translate_tier(&el.text().collect::<String>()))
            .unwrap_or_else(|| "Apex 猎杀者".into());

        let avatar_url = row
            .select(&sel.avatar)
            .next()
            .and_then(|el| el.value().attr("src"))
            .map(str::trim)
            .filter(|s| is_allowed_media_url(s))
            .map(ToString::to_string);

        let legend = row.select(&sel.sub).next().and_then(|sub| {
            // First direct text node inside .ar2-r__sub is the legend name (e.g. "Seer")
            sub.children()
                .filter_map(|c| c.value().as_text().map(|t| t.text.trim()))
                .find(|s| !s.is_empty())
                .map(ToString::to_string)
        });

        let party = row
            .select(&sel.party)
            .next()
            .map(|el| el.text().collect::<String>().trim().to_string())
            .filter(|s| !s.is_empty());

        let last_match_delta = row
            .select(&sel.last)
            .next()
            .and_then(|el| parse_signed_i32_inside(&el.text().collect::<String>()));

        let rp = row
            .select(&sel.rp)
            .next()
            .and_then(|el| parse_u32_clean(&el.text().collect::<String>()))
            .unwrap_or(0);

        let delta_24h = row
            .select(&sel.delta)
            .next()
            .and_then(|el| parse_signed_i32_inside(&el.text().collect::<String>()));

        let presence_raw = row
            .select(&sel.status)
            .next()
            .map(|el| el.text().collect::<String>().trim().to_string())
            .unwrap_or_default();

        let class_str = row.value().attr("class").unwrap_or_default();
        let presence_state = if class_str.contains("is-match") {
            "in_match".to_string()
        } else if class_str.contains("is-idle") || class_str.contains("is-lobby") {
            "in_lobby".to_string()
        } else {
            "offline".to_string()
        };

        entries.push(LeaderboardEntry {
            rank,
            display_name,
            profile_slug,
            platform,
            tier,
            rp,
            delta_24h,
            last_match_delta,
            legend,
            avatar_url,
            party,
            presence: translate_presence_zh(&presence_raw),
            presence_state,
            live_squad_size: None,
        });
    }

    if entries.is_empty() {
        return Err(AppError::new(
            ErrorCode::SourceChanged,
            "猎杀排行榜页面结构已变更，未能解析榜单数据。",
        ));
    }

    Ok(LeaderboardPage {
        platform,
        page,
        entries,
        pred_cap_rp: None,
        fetched_at_utc: fetched_at_utc.to_string(),
        source_label: "ApexRanked 实时猎杀榜".into(),
        source_url: source_url.to_string(),
    })
}

pub async fn fetch_leaderboard_player_profile(
    transport: &dyn HttpTransport,
    profile_slug: &str,
    platform: Platform,
    request_id: &str,
) -> Result<Snapshot, AppError> {
    let _ = apexranked_platform_param(platform)?;
    let cleaned = validate_apexranked_slug(profile_slug)
        .map_err(|_| AppError::invalid_input("猎杀榜玩家标识无效。"))?;
    let encoded = encode_path_segment(cleaned);

    let url = format!("{APEXRANKED_ORIGIN}/{encoded}");
    let resp = transport.get(&url).await?;
    if resp.status == 404 {
        return Err(AppError::not_found("未找到该猎杀榜玩家页面。"));
    }
    if resp.status == 429 {
        return Err(AppError::rate_limited(
            "请求过于频繁，请稍后再试。",
            resp.retry_after_s,
        ));
    }
    if resp.status == 401 || resp.status == 403 || is_verification_interstitial(&resp.body) {
        return Err(AppError::new(
            ErrorCode::VerificationRequired,
            "猎杀榜玩家页返回安全验证或访问限制，请稍后重试或直接打开原站查看。",
        ));
    }
    if resp.status >= 400 {
        return Err(AppError::new(
            ErrorCode::SourceChanged,
            format!("读取猎杀玩家档案失败（HTTP {}）。", resp.status),
        ));
    }
    let fetched_at = Utc::now().to_rfc3339();
    parse_apexranked_player_html(&resp.body, cleaned, platform, &url, &fetched_at, request_id)
}

pub fn parse_apexranked_player_html(
    html: &str,
    profile_slug: &str,
    platform: Platform,
    source_url: &str,
    fetched_at_utc: &str,
    request_id: &str,
) -> Result<Snapshot, AppError> {
    let sel = selectors();
    let doc = Html::parse_document(html);
    let display_name = doc
        .select(&sel.hero_h1)
        .next()
        .map(|el| el.text().collect::<String>().trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::new(ErrorCode::SourceChanged, "未能从玩家页解析名称。"))?;

    let avatar_url = doc
        .select(&sel.hero_av)
        .next()
        .and_then(|el| el.value().attr("src"))
        .map(str::trim)
        .filter(|s| is_allowed_media_url(s))
        .map(ToString::to_string);

    let mut tier_raw = String::new();
    let mut current_rp: Option<u32> = None;
    let mut ladder_pos: Option<u32> = None;
    let mut season: Option<u32> = None;
    let mut split: Option<u32> = None;

    for sp in doc.select(&sel.hero_meta_span) {
        let txt = sp.text().collect::<String>().trim().to_string();
        if sp
            .value()
            .attr("class")
            .unwrap_or_default()
            .contains("pl2-tier")
        {
            tier_raw = txt;
        } else if txt.ends_with("RP") {
            current_rp = parse_u32_clean(&txt);
        } else if txt.starts_with('#') {
            ladder_pos = txt
                .trim_start_matches('#')
                .split_whitespace()
                .next()
                .and_then(parse_u32_clean);
        } else if txt.len() >= 7
            && txt.is_char_boundary(7)
            && txt[..7].eq_ignore_ascii_case("season ")
        {
            let mut nums = txt.split_whitespace().filter_map(|w| w.parse::<u32>().ok());
            if let Some(s) = nums.next() {
                season = Some(s);
            }
            if let Some(sp_n) = nums.next() {
                split = Some(sp_n);
            }
        }
    }

    let rank = match (tier_raw.is_empty(), ladder_pos) {
        (false, Some(pos)) if find_ascii_icase(&tier_raw, "predator").is_some() => {
            Some(format!("Apex 猎杀者 #{pos}"))
        }
        (false, _) => Some(translate_tier(&tier_raw)),
        (true, Some(pos)) => Some(format!("Apex 猎杀者 #{pos}")),
        _ => None,
    };

    let realtime = doc.select(&sel.presence).next().map(|el| {
        let txt = el.text().collect::<String>().trim().to_string();
        let is_in_game = find_ascii_icase(&txt, "match").is_some();
        let is_online = is_in_game
            || find_ascii_icase(&txt, "lobby").is_some()
            || find_ascii_icase(&txt, "online").is_some();
        RealtimePresence {
            is_online,
            is_in_game,
            state_text: translate_presence_zh(&txt),
            party_full: false,
        }
    });

    // Parse live ranked match table (.pl2-tbl--games tbody tr)
    let mut cards: Vec<RankedCard> = Vec::new();
    for tr in doc.select(&sel.games_tr).take(25) {
        let mut tds = tr.select(&sel.td);
        let (Some(td0), Some(td1), Some(td2), Some(td3)) =
            (tds.next(), tds.next(), tds.next(), tds.next())
        else {
            continue;
        };
        let observed_label = Some(clean_cell_text(td0)).filter(|s| !s.is_empty());
        let legend = extract_legend_cell_name(td1, &sel.lg_name);
        let legend_icon_url = td1
            .select(&sel.lg_img)
            .next()
            .and_then(|el| el.value().attr("src"))
            .map(str::trim)
            .filter(|s| is_allowed_media_url(s))
            .map(ToString::to_string);
        let Some(rp_delta) = parse_signed_i32_inside(&clean_cell_text(td2)) else {
            continue;
        };
        let rp_after = parse_u32_clean(&clean_cell_text(td3));
        let party = tds
            .next()
            .map(clean_cell_text)
            .filter(|s| !s.is_empty() && s != "—");
        let map = tds
            .next()
            .map(clean_cell_text)
            .filter(|s| !s.is_empty() && s != "—");

        cards.push(RankedCard {
            source_match_id: None,
            display_order: (cards.len() + 1) as u32,
            ended_at_utc: None,
            observed_label,
            duration_s: None,
            map,
            legend,
            legend_icon_url,
            party,
            rp_delta,
            rp_after,
            damage: None,
            kills: None,
            wins: None,
            weapon_damage_notes: Vec::new(),
            teammates: Teammates::Unknown,
            origin: CardOrigin::LiveApexRanked,
        });
    }

    let ranked_overview = parse_ranked_overview(&doc, sel);
    let grind_sessions = parse_grind_sessions(&doc, sel);
    let ranked_legends = parse_ranked_legends(&doc, sel);
    let party_breakdown = parse_party_breakdown(&doc, sel);
    let split_finishes = parse_split_finishes(&doc, sel);

    let current_legend = cards
        .first()
        .and_then(|c| c.legend.clone())
        .or_else(|| ranked_legends.first().map(|l| l.legend.clone()));
    let metrics = compute_window_metrics(&cards, current_rp, Some(DEFAULT_RECENT_WINDOW));
    let metrics_all = compute_window_metrics(&cards, current_rp, None);

    let history = if cards.is_empty() {
        History::EmptySplit {
            reason: "该猎杀榜玩家近期暂无已记录排位对局。".into(),
        }
    } else {
        History::Recorded {
            cards,
            page_totals: None,
        }
    };

    let rank_img_url = if rank.as_deref().unwrap_or("").contains("猎杀") {
        Some("https://api.mozambiquehe.re/assets/ranks/apexpredator1.png".to_string())
    } else if rank.as_deref().unwrap_or("").contains("大师") {
        Some("https://api.mozambiquehe.re/assets/ranks/master1.png".to_string())
    } else {
        None
    }
    .filter(|s| is_allowed_media_url(s));

    Ok(Snapshot {
        schema_version: SCHEMA_VERSION,
        request_id: request_id.to_string(),
        namespace: DataNamespace::Live,
        player: PlayerRef {
            source: SourceId::ApexRanked,
            platform,
            profile_key: profile_slug.to_string(),
            display_name,
            verified_uid: None,
        },
        season,
        split,
        rank,
        current_rp,
        current_legend,
        avatar_url: avatar_url.clone(),
        club_tag: None,
        rank_img_url,
        rank_top_percent: ladder_pos.map(|p| format!("平台第 #{p} 名")),
        rank_global_pos: None,
        rank_global_percent: None,
        ladder_pos,
        legend_banner_url: avatar_url,
        legend_icon_url: None,
        account_level: None,
        prestige_level: None,
        level_progress_pct: None,
        realtime,
        ban_status: None,
        cosmetics: None,
        account_badges: Vec::new(),
        legend_badges: Vec::new(),
        equipped_trackers: Vec::new(),
        all_legends: Vec::new(),
        career_totals: None,
        ranked_overview,
        grind_sessions,
        ranked_legends,
        party_breakdown,
        split_finishes,
        live_squad: None,
        observed_teammates: Vec::new(),
        apex_ranked_slug: Some(profile_slug.to_string()),
        history,
        squad_status: SquadStatus::Unknown,
        metrics,
        metrics_all,
        evidence: vec![EvidenceItem {
            module: "profile".into(),
            source: SourceId::ApexRanked,
            source_label: "ApexRanked 实时猎杀榜".into(),
            source_url: Some(source_url.to_string()),
            fetched_at_utc: Some(fetched_at_utc.to_string()),
            observed_date_beijing: None,
            cached_at_utc: None,
            acquisition: "live_apexranked_ssr".into(),
            stale: false,
        }],
        warnings: Vec::new(),
    })
}

pub async fn fetch_live_lobbies(
    transport: &dyn HttpTransport,
    platform: Platform,
) -> Result<LiveLobbiesSnapshot, AppError> {
    let plat = apexranked_platform_param(platform)?;
    let url = format!("{APEXRANKED_ORIGIN}/api/lobbies?platform={plat}");
    let resp = transport.get(&url).await?;
    if resp.status == 429 {
        return Err(AppError::rate_limited(
            "实时对局大厅接口限流，请稍后再试。",
            resp.retry_after_s,
        ));
    }
    if resp.status == 401 || resp.status == 403 || is_verification_interstitial(&resp.body) {
        return Err(AppError::new(
            ErrorCode::VerificationRequired,
            "实时对局大厅返回安全验证或访问限制，请稍后重试。",
        ));
    }
    if resp.status >= 400 {
        return Err(AppError::new(
            ErrorCode::SourceChanged,
            format!("获取实时对局大厅失败（HTTP {}）。", resp.status),
        ));
    }
    parse_live_lobbies_json(&resp.body, platform)
}

pub fn parse_live_lobbies_json(
    body: &str,
    platform: Platform,
) -> Result<LiveLobbiesSnapshot, AppError> {
    let root: Value = serde_json::from_str(body)
        .map_err(|_| AppError::new(ErrorCode::SourceChanged, "实时对局大厅 JSON 解析失败。"))?;

    let generated_at = root
        .get("generated_at")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| Utc::now().to_rfc3339());

    let active_lobbies = json_u32(&root, "active_lobbies").unwrap_or(0);
    let preds_in_match = json_u32(&root, "preds_in_match").unwrap_or(0);

    let lobbies = root
        .get("lobbies")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let key = json_str(item, "key")?;
                    let game_mode =
                        json_str(item, "game_mode").unwrap_or_else(|| "Ranked Leagues".into());
                    let map_name = json_str(item, "map_name").unwrap_or_else(|| "Unknown".into());
                    let match_sec = json_u32(item, "match_sec").unwrap_or(0);
                    let pred_density = json_u32(item, "pred_density").unwrap_or(0);
                    let avg_ladder_pos = item.get("avg_ladder_pos").and_then(Value::as_f64);
                    let difficulty_score = json_u32(item, "difficulty_score").unwrap_or(0);
                    let difficulty_heat = json_u32(item, "difficulty_heat").unwrap_or(0);
                    let squads_left = json_u32(item, "squads_left_median")
                        .or_else(|| json_u32(item, "squads_left"));
                    let confirmed_stacks = json_u32(item, "confirmed_stacks_present")
                        .or_else(|| json_u32(item, "confirmed_stacks"))
                        .unwrap_or(0);

                    let members = item
                        .get("members")
                        .and_then(Value::as_array)
                        .map(|m_arr| {
                            m_arr
                                .iter()
                                .filter_map(|m| {
                                    let name = json_str(m, "name")?;
                                    let ladder_pos = json_u32(m, "ladder_pos").filter(|&p| p > 0);
                                    let rp = json_u32(m, "rp").unwrap_or(0);
                                    let legend = json_str(m, "character_name")
                                        .or_else(|| json_str(m, "legend"));
                                    let squad_group = json_u32(m, "squad_group").filter(|&g| g > 0);
                                    let profile_slug = json_str(m, "url")
                                        .or_else(|| json_str(m, "profile_slug"))
                                        .or_else(|| json_str(m, "slug"))
                                        .map(|s| s.trim_start_matches('/').to_string())
                                        .filter(|s| !s.is_empty() && !s.contains('/'));
                                    Some(LobbyMember {
                                        name,
                                        ladder_pos,
                                        rp,
                                        legend,
                                        squad_group,
                                        profile_slug,
                                    })
                                })
                                .collect()
                        })
                        .unwrap_or_default();

                    Some(LiveLobby {
                        key,
                        game_mode,
                        map_name,
                        match_sec,
                        pred_density,
                        avg_ladder_pos,
                        difficulty_score,
                        difficulty_heat,
                        squads_left,
                        confirmed_stacks,
                        members,
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    Ok(LiveLobbiesSnapshot {
        platform,
        generated_at,
        active_lobbies,
        preds_in_match,
        lobbies,
    })
}

pub async fn search_apexranked_players(
    transport: &dyn HttpTransport,
    query: &str,
    platform: Platform,
) -> Result<Vec<SearchSuggestion>, AppError> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let plat = apexranked_platform_param(platform)?;
    let mut url = Url::parse(&format!("{APEXRANKED_ORIGIN}/api/search"))
        .map_err(|_| AppError::invalid_input("搜索地址构造失败。"))?;
    url.query_pairs_mut()
        .append_pair("q", trimmed)
        .append_pair("platform", plat);

    let resp = transport.get(url.as_str()).await?;
    if resp.status == 429 {
        return Err(AppError::rate_limited(
            "玩家联想搜索接口限流，请稍后再试。",
            resp.retry_after_s,
        ));
    }
    if resp.status == 401 || resp.status == 403 || is_verification_interstitial(&resp.body) {
        return Err(AppError::new(
            ErrorCode::VerificationRequired,
            "玩家搜索返回安全验证或访问限制，请稍后重试。",
        ));
    }
    if resp.status >= 400 {
        return Err(AppError::new(
            ErrorCode::SourceChanged,
            format!("玩家搜索请求失败（HTTP {}）。", resp.status),
        ));
    }
    parse_search_json(&resp.body, platform)
}

pub fn parse_search_json(
    body: &str,
    default_platform: Platform,
) -> Result<Vec<SearchSuggestion>, AppError> {
    let root: Value = serde_json::from_str(body)
        .map_err(|_| AppError::new(ErrorCode::SourceChanged, "玩家搜索结果 JSON 解析失败。"))?;

    let arr = root
        .get("results")
        .and_then(Value::as_array)
        .or_else(|| root.as_array())
        .ok_or_else(|| {
            AppError::new(ErrorCode::SourceChanged, "玩家搜索响应缺少 results 列表。")
        })?;

    let mut out = Vec::new();
    for item in arr {
        let Some(display_name) = json_str(item, "display_name") else {
            continue;
        };
        let player_uid = item.get("player_uid").and_then(|v| {
            v.as_u64()
                .filter(|&n| n > 0)
                .map(|n| n.to_string())
                .or_else(|| v.as_i64().filter(|&n| n > 0).map(|n| n.to_string()))
                .or_else(|| {
                    v.as_str()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(ToString::to_string)
                })
        });
        let platform = json_str(item, "platform")
            .map(|s| Platform::from_str_loose(&s))
            .unwrap_or(default_platform);
        let rp = json_u32(item, "rank_score");
        let ladder_pos = json_u32(item, "rank_ladder_pos").filter(|&p| p > 0);
        let rank_name = item
            .pointer("/rank/tier_name")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(translate_tier);
        let legend = json_str(item, "character_name");
        let profile_slug = json_str(item, "url")
            .map(|u| u.trim_start_matches('/').to_string())
            .filter(|s| !s.is_empty() && !s.contains('/'));
        let last_seen_at = json_str(item, "last_seen_at");

        out.push(SearchSuggestion {
            display_name,
            player_uid,
            platform,
            rp,
            ladder_pos,
            rank_name,
            legend,
            profile_slug,
            last_seen_at,
        });
    }

    Ok(out)
}

pub fn find_live_squad_for_player(
    lobbies: &LiveLobbiesSnapshot,
    candidate_names: &[&str],
) -> Option<LiveSquadMatch> {
    let targets: Vec<&str> = candidate_names
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    if targets.is_empty() {
        return None;
    }
    for lobby in &lobbies.lobbies {
        if let Some((self_idx, self_member)) = lobby.members.iter().enumerate().find(|(_, m)| {
            let member_name = m.name.trim();
            targets
                .iter()
                .any(|target| ascii_fast_eq_icase(member_name, target))
        }) {
            let my_group = self_member.squad_group;
            let mut squadmates = Vec::new();
            let mut other_lobby_preds = Vec::new();
            for (idx, m) in lobby.members.iter().enumerate() {
                if idx == self_idx {
                    continue;
                }
                if my_group.is_some() && m.squad_group == my_group {
                    squadmates.push(m.clone());
                } else {
                    other_lobby_preds.push(m.clone());
                }
            }
            return Some(LiveSquadMatch {
                lobby_key: lobby.key.clone(),
                map_name: lobby.map_name.clone(),
                game_mode: lobby.game_mode.clone(),
                match_sec: lobby.match_sec,
                squads_left: lobby.squads_left,
                pred_density: lobby.pred_density,
                difficulty_heat: lobby.difficulty_heat,
                squadmates,
                other_lobby_preds,
            });
        }
    }
    None
}

fn parse_ranked_overview(doc: &Html, sel: &LeaderboardSelectors) -> Option<RankedOverview> {
    let mut games_7d: Option<u32> = None;
    let mut net_rp_7d: Option<i32> = None;
    let mut best_game: Option<i32> = None;
    let mut worst_game: Option<i32> = None;
    let mut pred_buffer_rp: Option<i32> = None;

    for card in doc.select(&sel.tele_card) {
        let full_text = clean_cell_text(card);
        let val_text = extract_tele_card_value(card, &sel.tele_val, &sel.tele_child, &full_text);

        if find_ascii_icase(&full_text, "above the live cutoff").is_some()
            || find_ascii_icase(&full_text, "below the live cutoff").is_some()
            || find_ascii_icase(&full_text, "vs current").is_some()
            || find_ascii_icase(&full_text, "cutoff").is_some()
            || find_ascii_icase(&full_text, "buffer").is_some()
        {
            if let Some(mut v) = parse_signed_i32_inside(&val_text) {
                if find_ascii_icase(&full_text, "below").is_some() && v > 0 {
                    v = -v;
                }
                pred_buffer_rp = Some(v);
            }
        } else if find_ascii_icase(&full_text, "best").is_some() {
            best_game = parse_signed_i32_inside(&val_text);
        } else if find_ascii_icase(&full_text, "worst").is_some() {
            worst_game = parse_signed_i32_inside(&val_text);
        } else if find_ascii_icase(&full_text, "net").is_some()
            || (find_ascii_icase(&full_text, "7d").is_some()
                && find_ascii_icase(&full_text, "rp").is_some())
        {
            net_rp_7d = parse_signed_i32_inside(&val_text);
        } else if find_ascii_icase(&full_text, "game").is_some()
            || find_ascii_icase(&full_text, "match").is_some()
        {
            games_7d = parse_u32_clean(&val_text);
        }
    }

    if pred_buffer_rp.is_none() {
        let mut probe_buf = String::with_capacity(140);
        for el in doc.select(&sel.cutoff_probe) {
            if !fill_bounded_cell_text(el, 140, &mut probe_buf) {
                continue;
            }
            if find_ascii_icase(&probe_buf, "above the live cutoff").is_some()
                || find_ascii_icase(&probe_buf, "below the live cutoff").is_some()
                || find_ascii_icase(&probe_buf, "vs current").is_some()
            {
                let cleaned = strip_non_value_tokens(&probe_buf);
                if let Some(mut v) = parse_signed_i32_inside(&cleaned) {
                    if find_ascii_icase(&probe_buf, "below").is_some() && v > 0 {
                        v = -v;
                    }
                    pred_buffer_rp = Some(v);
                    break;
                }
            }
        }
    }

    if games_7d.is_none()
        && net_rp_7d.is_none()
        && best_game.is_none()
        && worst_game.is_none()
        && pred_buffer_rp.is_none()
    {
        None
    } else {
        Some(RankedOverview {
            games_7d,
            net_rp_7d,
            best_game,
            worst_game,
            pred_buffer_rp,
        })
    }
}

fn extract_tele_card_value(
    card: ElementRef<'_>,
    val_sel: &Selector,
    child_sel: &Selector,
    full_text: &str,
) -> String {
    for el in card.select(val_sel) {
        let txt = clean_cell_text(el);
        if !txt.is_empty() {
            let cleaned = strip_non_value_tokens(&txt);
            if parse_signed_i32_inside(&cleaned).is_some() {
                return cleaned;
            }
        }
    }
    for el in card.select(child_sel) {
        let txt = clean_cell_text(el);
        let cleaned = strip_non_value_tokens(&txt);
        if !cleaned.is_empty()
            && cleaned
                .chars()
                .next()
                .is_some_and(|c| c == '+' || c == '-' || c == '−' || c.is_ascii_digit())
            && parse_signed_i32_inside(&cleaned).is_some()
        {
            return cleaned;
        }
    }
    strip_non_value_tokens(full_text)
}

fn strip_non_value_tokens(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for tok in raw.split_whitespace() {
        let trimmed = tok.trim_matches(|c: char| matches!(c, '(' | ')' | '[' | ']' | ':' | ','));
        if trimmed.starts_with('#')
            || trimmed.eq_ignore_ascii_case("7d")
            || trimmed.eq_ignore_ascii_case("7-day")
            || trimmed.eq_ignore_ascii_case("24h")
            || trimmed.eq_ignore_ascii_case("30d")
            || trimmed.eq_ignore_ascii_case("14d")
        {
            continue;
        }
        if !out.is_empty() {
            out.push(' ');
        }
        out.push_str(tok);
    }
    out
}

fn parse_grind_sessions(doc: &Html, sel: &LeaderboardSelectors) -> Vec<GrindSession> {
    let mut out = Vec::new();
    for tr in doc.select(&sel.sess_tr) {
        let mut tds = tr.select(&sel.td);
        let (
            Some(td0),
            Some(td1),
            Some(td2),
            Some(td3),
            Some(td4),
            Some(td5),
            Some(td6),
            Some(td7),
        ) = (
            tds.next(),
            tds.next(),
            tds.next(),
            tds.next(),
            tds.next(),
            tds.next(),
            tds.next(),
            tds.next(),
        )
        else {
            continue;
        };
        let started_label = clean_cell_text(td0);
        if started_label.is_empty() {
            continue;
        }
        let games = parse_u32_clean(&clean_cell_text(td1)).unwrap_or(0);
        let net_rp = parse_signed_i32_inside(&clean_cell_text(td2)).unwrap_or(0);
        let pos_neg_label = clean_cell_text(td3);
        let best_gain = parse_signed_i32_inside(&clean_cell_text(td4)).unwrap_or(0);
        let worst_loss = parse_signed_i32_inside(&clean_cell_text(td5)).unwrap_or(0);
        let length_label = clean_cell_text(td6);
        let status = clean_cell_text(td7);

        out.push(GrindSession {
            started_label,
            games,
            net_rp,
            pos_neg_label,
            best_gain,
            worst_loss,
            length_label,
            status,
        });
    }
    out
}

fn parse_ranked_legends(doc: &Html, sel: &LeaderboardSelectors) -> Vec<RankedLegendStat> {
    let mut out = Vec::new();
    for tr in doc.select(&sel.legends_tr) {
        let mut tds = tr.select(&sel.td);
        let (Some(td0), Some(td1), Some(td2), Some(td3), Some(td4)) =
            (tds.next(), tds.next(), tds.next(), tds.next(), tds.next())
        else {
            continue;
        };
        let Some(legend) = extract_legend_cell_name(td0, &sel.lg_name) else {
            continue;
        };
        let games = parse_u32_clean(&clean_cell_text(td1)).unwrap_or(0);
        let share_label = clean_share_percent(&clean_cell_text(td2));
        let net_rp = parse_signed_i32_inside(&clean_cell_text(td3)).unwrap_or(0);
        let avg_rp = parse_signed_i32_inside(&clean_cell_text(td4)).unwrap_or(0);
        out.push(RankedLegendStat {
            legend,
            games,
            share_label,
            net_rp,
            avg_rp,
        });
    }
    out
}

fn parse_party_breakdown(doc: &Html, sel: &LeaderboardSelectors) -> Vec<PartyStat> {
    let mut out = Vec::new();
    for tr in doc.select(&sel.party_tr) {
        let mut tds = tr.select(&sel.td);
        let (Some(td0), Some(td1), Some(td2), Some(td3), Some(td4)) =
            (tds.next(), tds.next(), tds.next(), tds.next(), tds.next())
        else {
            continue;
        };
        let party = clean_cell_text(td0);
        if party.is_empty() {
            continue;
        }
        let games = parse_u32_clean(&clean_cell_text(td1)).unwrap_or(0);
        let share_label = clean_share_percent(&clean_cell_text(td2));
        let net_rp = parse_signed_i32_inside(&clean_cell_text(td3)).unwrap_or(0);
        let avg_rp = parse_signed_i32_inside(&clean_cell_text(td4)).unwrap_or(0);
        out.push(PartyStat {
            party,
            games,
            share_label,
            net_rp,
            avg_rp,
        });
    }
    out
}

fn clean_share_percent(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(pct_idx) = trimmed.find('%') {
        let before = trimmed[..pct_idx].trim_end();
        let num_part = before
            .rsplit_once(char::is_whitespace)
            .map(|(_, last)| last)
            .unwrap_or(before);
        if !num_part.is_empty() && num_part.chars().any(|c| c.is_ascii_digit()) {
            return format!("{num_part}%");
        }
        return trimmed[..=pct_idx].trim().to_string();
    }
    trimmed
        .split('(')
        .next()
        .unwrap_or(trimmed)
        .trim()
        .to_string()
}

fn parse_split_finishes(doc: &Html, sel: &LeaderboardSelectors) -> Vec<SplitFinish> {
    let mut out = Vec::new();
    for table in doc.select(&sel.table) {
        let cls = table.value().attr("class").unwrap_or_default();
        if cls.contains("pl2-tbl--games")
            || cls.contains("pl2-tbl--sess")
            || cls.contains("pl2-tbl--legends")
            || cls.contains("pl2-tbl--party")
        {
            continue;
        }

        let first_th_is_split = table
            .select(&sel.th)
            .next()
            .map(|th| {
                let txt = clean_cell_text(th);
                txt.len() >= 5 && txt.is_char_boundary(5) && txt[..5].eq_ignore_ascii_case("split")
            })
            .unwrap_or(false);

        let parent_has_split_heading = table
            .parent()
            .and_then(ElementRef::wrap)
            .map(|parent| {
                parent.select(&sel.split_heading).any(|h| {
                    let txt = clean_cell_text(h);
                    find_ascii_icase(&txt, "split finish").is_some()
                })
            })
            .unwrap_or(false);

        if !first_th_is_split && !cls.contains("split") && !parent_has_split_heading {
            continue;
        }

        let mut body_rows = table.select(&sel.tbody_tr).peekable();
        if body_rows.peek().is_some() {
            for tr in body_rows {
                push_split_finish_row(tr, sel, &mut out);
            }
        } else {
            for tr in table.select(&sel.tr) {
                push_split_finish_row(tr, sel, &mut out);
            }
        }
        if !out.is_empty() {
            break;
        }
    }
    out
}

fn push_split_finish_row(
    tr: ElementRef<'_>,
    sel: &LeaderboardSelectors,
    out: &mut Vec<SplitFinish>,
) {
    let mut tds = tr.select(&sel.td);
    let (Some(td0), Some(td1), Some(td2), Some(td3)) =
        (tds.next(), tds.next(), tds.next(), tds.next())
    else {
        return;
    };
    let split_label = clean_cell_text(td0);
    if split_label.is_empty() {
        return;
    }
    let rp = parse_u32_clean(&clean_cell_text(td1)).unwrap_or(0);
    let position_label = clean_cell_text(td2);
    let last_seen_utc = clean_cell_text(td3);
    out.push(SplitFinish {
        split_label,
        rp,
        position_label,
        last_seen_utc,
    });
}

fn clean_cell_text(el: ElementRef<'_>) -> String {
    let mut out = String::new();
    for word in el.text().flat_map(str::split_whitespace) {
        if !out.is_empty() {
            out.push(' ');
        }
        out.push_str(word);
    }
    out
}

fn fill_bounded_cell_text(el: ElementRef<'_>, max_bytes: usize, out: &mut String) -> bool {
    out.clear();
    let mut raw_bytes = 0usize;
    let raw_limit = max_bytes.saturating_mul(2);
    for chunk in el.text() {
        raw_bytes = raw_bytes.saturating_add(chunk.len());
        if raw_bytes > raw_limit {
            out.clear();
            return false;
        }
        for word in chunk.split_whitespace() {
            let extra = usize::from(!out.is_empty()) + word.len();
            if out.len() + extra > max_bytes {
                out.clear();
                return false;
            }
            if !out.is_empty() {
                out.push(' ');
            }
            out.push_str(word);
        }
    }
    !out.is_empty()
}

fn extract_legend_cell_name(td: ElementRef<'_>, lg_name_sel: &Selector) -> Option<String> {
    if let Some(el) = td.select(lg_name_sel).next() {
        let name = clean_cell_text(el);
        if !name.is_empty() {
            return Some(name);
        }
    }
    let raw = clean_cell_text(td);
    if raw.is_empty() {
        return None;
    }
    let mut chars = raw.chars();
    if let (Some(c0), Some(c1), Some(c2)) = (chars.next(), chars.next(), chars.next()) {
        if c0.is_ascii_uppercase() && c1 == ' ' && c2.is_ascii_uppercase() {
            return Some(raw[2..].trim().to_string());
        }
        if c0.is_ascii_uppercase() && c1 == c0 && c2.is_ascii_lowercase() {
            return Some(raw[1..].to_string());
        }
    }
    Some(raw)
}

fn json_str(obj: &Value, key: &str) -> Option<String> {
    obj.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
}

fn json_u32(obj: &Value, key: &str) -> Option<u32> {
    obj.get(key).and_then(|v| {
        v.as_u64()
            .and_then(|n| u32::try_from(n).ok())
            .or_else(|| v.as_i64().and_then(|n| u32::try_from(n).ok()))
    })
}

fn find_ascii_icase(haystack: &str, needle_lower: &str) -> Option<usize> {
    let needle = needle_lower.as_bytes();
    let Some(&first) = needle.first() else {
        return Some(0);
    };
    haystack
        .as_bytes()
        .windows(needle.len())
        .position(|w| w[0].eq_ignore_ascii_case(&first) && w.eq_ignore_ascii_case(needle))
}

fn translate_tier(raw: &str) -> String {
    let t = raw.trim();
    if find_ascii_icase(t, "predator").is_some() {
        "Apex 猎杀者".into()
    } else if find_ascii_icase(t, "master").is_some() {
        "大师".into()
    } else if find_ascii_icase(t, "diamond").is_some() {
        "钻石".into()
    } else if find_ascii_icase(t, "platinum").is_some() {
        "白金".into()
    } else if find_ascii_icase(t, "gold").is_some() {
        "黄金".into()
    } else if find_ascii_icase(t, "silver").is_some() {
        "白银".into()
    } else if find_ascii_icase(t, "bronze").is_some() {
        "青铜".into()
    } else if find_ascii_icase(t, "rookie").is_some() {
        "菜鸟".into()
    } else {
        t.to_string()
    }
}

fn replace_ascii_at(text: &str, idx: usize, needle_len: usize, replacement: &str) -> String {
    let end = idx + needle_len;
    if text.is_char_boundary(idx) && text.is_char_boundary(end) {
        let mut out = String::with_capacity(text.len() - needle_len + replacement.len());
        out.push_str(&text[..idx]);
        out.push_str(replacement);
        out.push_str(&text[end..]);
        return out;
    }
    text.to_string()
}

fn translate_presence_zh(raw: &str) -> String {
    let t = raw.trim();
    if t.is_empty()
        || find_ascii_icase(t, "no recent").is_some()
        || find_ascii_icase(t, "offline").is_some()
    {
        "离线 / 无近期活动".into()
    } else if let Some(idx) = find_ascii_icase(t, "in ranked match") {
        replace_ascii_at(t, idx, "in ranked match".len(), "排位游戏中")
    } else if let Some(idx) = find_ascii_icase(t, "in match") {
        replace_ascii_at(t, idx, "in match".len(), "游戏中")
    } else if let Some(idx) = find_ascii_icase(t, "in lobby") {
        replace_ascii_at(t, idx, "in lobby".len(), "大厅中")
    } else {
        t.to_string()
    }
}

fn parse_u32_clean(raw: &str) -> Option<u32> {
    let mut acc: u32 = 0;
    let mut has_digit = false;
    for b in raw.bytes() {
        if b.is_ascii_digit() {
            has_digit = true;
            acc = acc.checked_mul(10)?.checked_add(u32::from(b - b'0'))?;
        }
    }
    has_digit.then_some(acc)
}

fn parse_signed_i32_inside(raw: &str) -> Option<i32> {
    let mut sign: i32 = 1;
    let mut acc: i32 = 0;
    let mut has_digit = false;
    let mut has_sign = false;
    for c in raw.chars() {
        if !has_digit {
            if c == '+' {
                sign = 1;
                has_sign = true;
            } else if c == '-' || c == '−' {
                sign = -1;
                has_sign = true;
            } else if let Some(d) = c.to_digit(10) {
                has_digit = true;
                acc = d as i32;
            } else if has_sign {
                // Preceding sign not followed by digits (e.g., "Pre-season +50")
                sign = 1;
                has_sign = false;
            }
        } else if let Some(d) = c.to_digit(10) {
            acc = acc.checked_mul(10)?.checked_add(d as i32)?;
        } else if c == ',' {
            continue;
        } else {
            break;
        }
    }
    if !has_digit {
        return None;
    }
    if sign < 0 {
        acc.checked_neg()
    } else {
        Some(acc)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SYNTHETIC_LB: &str = r#"
    <html><body>
      <a class="ar2-r is-match" href="/DCG_ShaoChieh">
        <span class="ar2-r__n">6</span>
        <span class="ar2-r__p">
          <span class="ar2-r__av"><img src="https://drop-assets.ea.com/seer.jpg" /></span>
          <span class="ar2-r__txt">
            <span class="ar2-r__nm"><b>DCG_ShaoChieh</b><em class="tier-predator">Apex Predator</em></span>
            <span class="ar2-r__sub">Seer<span class="ar2-plat">·PC</span><span class="ar2-party">TRIO</span><span class="ar2-last is-up">Last match +249</span></span>
          </span>
        </span>
        <span class="ar2-r__rp">57,893</span>
        <span class="ar2-r__d is-up">+1,902</span>
        <span class="ar2-r__s"><em>In match 13m</em></span>
      </a>
    </body></html>"#;

    #[test]
    fn parses_apexranked_leaderboard_rows() {
        let page = parse_apexranked_leaderboard_html(
            SYNTHETIC_LB,
            Platform::Pc,
            1,
            "https://apexranked.com/?platform=PC",
            "2026-12-31T08:00:00Z",
        )
        .unwrap();
        assert_eq!(page.entries.len(), 1);
        let e = &page.entries[0];
        assert_eq!(e.rank, 6);
        assert_eq!(e.display_name, "DCG_ShaoChieh");
        assert_eq!(e.profile_slug, "DCG_ShaoChieh");
        assert_eq!(e.rp, 57893);
        assert_eq!(e.delta_24h, Some(1902));
        assert_eq!(e.last_match_delta, Some(249));
        assert_eq!(e.legend.as_deref(), Some("Seer"));
        assert_eq!(e.presence_state, "in_match");
    }

    const SYNTHETIC_PLAYER_HTML: &str = r#"
    <html><body>
      <div class="pl2-hero">
        <div class="pl2-av"><img src="https://drop-assets.ea.com/rev.jpg" /></div>
        <div class="pl2-hero__id">
          <h1>PredAce</h1>
          <div class="pl2-hero__meta">
            <span class="pl2-tier">Apex Predator</span>
            <span>68,420 RP</span>
            <span>#12</span>
            <span>Season 31 Split 2</span>
          </div>
          <div class="pl2-presence">In ranked match 9m</div>
        </div>
      </div>

      <div class="ar2-tele">
        <div class="ar2-tele__c"><span>7D Games</span><b>92</b></div>
        <div class="ar2-tele__c"><span>7D Net RP</span><b>+4,810</b></div>
        <div class="ar2-tele__c"><span>Best Game</span><b>+392</b></div>
        <div class="ar2-tele__c"><span>Worst Game</span><b>-85</b></div>
        <div class="ar2-tele__c"><span>Above the live cutoff</span><b>+14,220</b></div>
      </div>

      <table class="pl2-tbl--games">
        <tbody>
          <tr>
            <td>12m ago</td>
            <td><span class="pl2-lg__av"><img src="https://drop-assets.ea.com/rev_icon.png" /></span><span class="pl2-lg__n">Revenant</span></td>
            <td>+265</td>
            <td>68,420</td>
            <td>TRIO</td>
            <td>World's Edge</td>
          </tr>
        </tbody>
      </table>

      <table class="pl2-tbl--sess">
        <tbody>
          <tr>
            <td>Today 14:20</td>
            <td>14</td>
            <td>+1,620</td>
            <td>10W / 4L</td>
            <td>+392</td>
            <td>-65</td>
            <td>3h 40m</td>
            <td>Live</td>
          </tr>
        </tbody>
      </table>

      <table class="pl2-tbl--legends">
        <tbody>
          <tr>
            <td><span class="pl2-lg__av">R</span><span class="pl2-lg__n">Revenant</span></td>
            <td>58</td>
            <td>63% (58 of 92)</td>
            <td>+3,420</td>
            <td>+59</td>
          </tr>
          <tr>
            <td>BBloodhound</td>
            <td>34</td>
            <td>37% (34 of 92)</td>
            <td>+1,390</td>
            <td>+41</td>
          </tr>
        </tbody>
      </table>

      <table class="pl2-tbl--party">
        <tbody>
          <tr>
            <td>TRIO</td>
            <td>78</td>
            <td>85% (78 of 92)</td>
            <td>+4,510</td>
            <td>+58</td>
          </tr>
          <tr>
            <td>SOLO</td>
            <td>14</td>
            <td>15% (14 of 92)</td>
            <td>+300</td>
            <td>+21</td>
          </tr>
        </tbody>
      </table>

      <section>
        <h3>Split finishes</h3>
        <table class="pl2-tbl">
          <thead>
            <tr><th>Split</th><th>RP</th><th>Position</th><th>Last seen</th></tr>
          </thead>
          <tbody>
            <tr>
              <td>S31 Split 1</td>
              <td>54,300</td>
              <td>#48</td>
              <td>2026-11-01T00:00:00Z</td>
            </tr>
          </tbody>
        </table>
      </section>
    </body></html>"#;

    #[test]
    fn parses_expanded_apexranked_player_html_tables_and_overview() {
        let snap = parse_apexranked_player_html(
            SYNTHETIC_PLAYER_HTML,
            "PredAce~pc-1111",
            Platform::Pc,
            "https://apexranked.com/PredAce~pc-1111",
            "2026-12-31T09:00:00Z",
            "req-ar-1",
        )
        .unwrap();

        assert_eq!(snap.player.display_name, "PredAce");
        assert_eq!(snap.apex_ranked_slug.as_deref(), Some("PredAce~pc-1111"));
        assert_eq!(snap.ladder_pos, Some(12));
        assert_eq!(snap.current_rp, Some(68420));

        let ov = snap.ranked_overview.as_ref().unwrap();
        assert_eq!(ov.games_7d, Some(92));
        assert_eq!(ov.net_rp_7d, Some(4810));
        assert_eq!(ov.best_game, Some(392));
        assert_eq!(ov.worst_game, Some(-85));
        assert_eq!(ov.pred_buffer_rp, Some(14220));

        assert_eq!(snap.grind_sessions.len(), 1);
        assert_eq!(snap.grind_sessions[0].started_label, "Today 14:20");
        assert_eq!(snap.grind_sessions[0].games, 14);
        assert_eq!(snap.grind_sessions[0].net_rp, 1620);
        assert_eq!(snap.grind_sessions[0].best_gain, 392);
        assert_eq!(snap.grind_sessions[0].worst_loss, -65);
        assert_eq!(snap.grind_sessions[0].status, "Live");

        assert_eq!(snap.ranked_legends.len(), 2);
        assert_eq!(snap.ranked_legends[0].legend, "Revenant");
        assert_eq!(snap.ranked_legends[0].games, 58);
        assert_eq!(snap.ranked_legends[0].share_label, "63%");
        assert_eq!(snap.ranked_legends[0].net_rp, 3420);
        assert_eq!(snap.ranked_legends[1].legend, "Bloodhound");
        assert_eq!(snap.ranked_legends[1].share_label, "37%");

        assert_eq!(snap.party_breakdown.len(), 2);
        assert_eq!(snap.party_breakdown[0].party, "TRIO");
        assert_eq!(snap.party_breakdown[0].share_label, "85%");
        assert_eq!(snap.party_breakdown[0].avg_rp, 58);
        assert_eq!(snap.party_breakdown[1].share_label, "15%");

        assert_eq!(snap.split_finishes.len(), 1);
        assert_eq!(snap.split_finishes[0].split_label, "S31 Split 1");
        assert_eq!(snap.split_finishes[0].rp, 54300);
        assert_eq!(snap.split_finishes[0].position_label, "#48");
    }

    #[test]
    fn parses_live_lobbies_json_and_finds_live_squad() {
        let body = r#"{
            "generated_at": "2026-12-31T09:15:00Z",
            "active_lobbies": 44,
            "preds_in_match": 176,
            "lobbies": [
                {
                    "key": "lobby-we-01",
                    "game_mode": "Ranked Leagues",
                    "map_name": "World's Edge",
                    "match_sec": 420,
                    "pred_density": 18,
                    "avg_ladder_pos": 286.7,
                    "difficulty_score": 241,
                    "difficulty_heat": 5,
                    "squads_left_median": 12,
                    "confirmed_stacks_present": 6,
                    "members": [
                        { "name": "AlphaPred", "ladder_pos": 81, "rp": 28668, "character_name": "Revenant", "squad_group": 1 },
                        { "name": "BetaMate", "ladder_pos": 95, "rp": 28100, "character_name": "Conduit", "squad_group": 1 },
                        { "name": "EnemyAce", "ladder_pos": 14, "rp": 44000, "character_name": "Bangalore", "squad_group": 2 }
                    ]
                }
            ]
        }"#;

        let snap = parse_live_lobbies_json(body, Platform::Pc).unwrap();
        assert_eq!(snap.active_lobbies, 44);
        assert_eq!(snap.preds_in_match, 176);
        assert_eq!(snap.lobbies.len(), 1);
        assert_eq!(snap.lobbies[0].squads_left, Some(12));
        assert_eq!(snap.lobbies[0].confirmed_stacks, 6);

        let found = find_live_squad_for_player(&snap, &["alphapred"]).unwrap();
        assert_eq!(found.lobby_key, "lobby-we-01");
        assert_eq!(found.map_name, "World's Edge");
        assert_eq!(found.squadmates.len(), 1);
        assert_eq!(found.squadmates[0].name, "BetaMate");
        assert_eq!(found.other_lobby_preds.len(), 1);
        assert_eq!(found.other_lobby_preds[0].name, "EnemyAce");

        // Multi-name matching: EA Origin ID misses, Steam display name hits
        let multi = find_live_squad_for_player(&snap, &["", "OriginAlias", "ALPHAPRED"]).unwrap();
        assert_eq!(multi.lobby_key, "lobby-we-01");
        assert_eq!(multi.squadmates.len(), 1);
        assert_eq!(multi.squadmates[0].name, "BetaMate");

        assert!(find_live_squad_for_player(&snap, &["NobodyHere", "OtherAlias"]).is_none());
        assert!(find_live_squad_for_player(&snap, &["", "   "]).is_none());
    }

    #[test]
    fn cleans_share_percent_labels() {
        assert_eq!(clean_share_percent("78% (45 of 58)"), "78%");
        assert_eq!(clean_share_percent("63%"), "63%");
        assert_eq!(clean_share_percent("12.5% (10 of 80)"), "12.5%");
        assert_eq!(clean_share_percent("<1% (1 of 200)"), "<1%");
        assert_eq!(clean_share_percent("78 % (45 of 58)"), "78%");
        assert_eq!(clean_share_percent("—"), "—");
    }

    #[test]
    fn parses_search_json_suggestions() {
        let body = r#"{
            "results": [
                {
                    "player_uid": 1013535542725,
                    "display_name": "twitch.tv/rreaa_",
                    "platform": "PC",
                    "rank_score": 96563,
                    "rank_ladder_pos": 1,
                    "rank": { "tier_name": "Apex Predator" },
                    "character_name": "Revenant",
                    "last_seen_at": "2026-12-31T09:00:00Z",
                    "url": "/twitch-tv-rreaa~pc-b01d"
                }
            ]
        }"#;

        let items = parse_search_json(body, Platform::Pc).unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].display_name, "twitch.tv/rreaa_");
        assert_eq!(items[0].player_uid.as_deref(), Some("1013535542725"));
        assert_eq!(items[0].rp, Some(96563));
        assert_eq!(items[0].ladder_pos, Some(1));
        assert_eq!(items[0].rank_name.as_deref(), Some("Apex 猎杀者"));
        assert_eq!(items[0].legend.as_deref(), Some("Revenant"));
        assert_eq!(
            items[0].profile_slug.as_deref(),
            Some("twitch-tv-rreaa~pc-b01d")
        );
    }

    #[test]
    fn parse_signed_i32_inside_handles_preceding_hyphens_and_presence_case_insensitive() {
        assert_eq!(parse_signed_i32_inside("Pre-season +50"), Some(50));
        assert_eq!(parse_signed_i32_inside("Pre-season -85"), Some(-85));
        assert_eq!(parse_signed_i32_inside("Pre-season 1,200"), Some(1200));
        assert_eq!(parse_signed_i32_inside("non-numeric-text"), None);
        assert_eq!(parse_signed_i32_inside("Last match +249"), Some(249));
        assert_eq!(parse_signed_i32_inside("-2147483648"), None);

        assert_eq!(translate_presence_zh("IN RANKED MATCH 9m"), "排位游戏中 9m");
        assert_eq!(translate_presence_zh("in match 13m"), "游戏中 13m");
        assert_eq!(translate_presence_zh("IN LOBBY"), "大厅中");

        let sw_err = apexranked_platform_param(Platform::Switch).unwrap_err();
        assert_eq!(sw_err.code, ErrorCode::InvalidInput);
    }

    #[test]
    fn live_lobbies_treats_squad_group_zero_as_none() {
        let body = r#"{
            "generated_at": "2026-12-31T09:15:00Z",
            "active_lobbies": 1,
            "preds_in_match": 2,
            "lobbies": [{
                "key": "lobby-zero-01",
                "game_mode": "Ranked Leagues",
                "map_name": "Olympus",
                "match_sec": 120,
                "pred_density": 2,
                "difficulty_score": 100,
                "difficulty_heat": 2,
                "members": [
                    { "name": "SoloA", "ladder_pos": 50, "rp": 30000, "squad_group": 0 },
                    { "name": "SoloB", "ladder_pos": 51, "rp": 29900, "squad_group": 0 }
                ]
            }]
        }"#;
        let snap = parse_live_lobbies_json(body, Platform::Pc).unwrap();
        assert_eq!(snap.lobbies[0].members[0].squad_group, None);
        assert_eq!(snap.lobbies[0].members[1].squad_group, None);

        let found = find_live_squad_for_player(&snap, &["soloa"]).unwrap();
        assert!(found.squadmates.is_empty());
        assert_eq!(found.other_lobby_preds.len(), 1);
        assert_eq!(found.other_lobby_preds[0].name, "SoloB");
    }
}
