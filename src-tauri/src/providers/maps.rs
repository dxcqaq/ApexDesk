use std::sync::OnceLock;

use chrono::{DateTime, TimeZone, Utc};
use scraper::{ElementRef, Html, Selector};

use crate::domain::{MapRotationSnapshot, RotationMode, RotationStatus, SourceId};
use crate::error::{AppError, ErrorCode};
use crate::providers::{is_verification_interstitial, HttpTransport};

pub const ALS_CURRENT_MAP_URL: &str = "https://apexlegendsstatus.com/current-map";

struct MapSelectors {
    card: Selector,
    container_ranked: Selector,
    container_pubs: Selector,
    container_ltm: Selector,
    container_wildcard: Selector,
    h2: Selector,
    timer: Selector,
    next_map: Selector,
}

static MAP_SELECTORS: OnceLock<MapSelectors> = OnceLock::new();

fn selectors() -> &'static MapSelectors {
    MAP_SELECTORS.get_or_init(|| MapSelectors {
        card: Selector::parse(".curmap-overview-card").unwrap(),
        container_ranked: Selector::parse(".container.brranked").unwrap(),
        container_pubs: Selector::parse(".container.sdcat").unwrap(),
        container_ltm: Selector::parse(".container.mixtape").unwrap(),
        container_wildcard: Selector::parse(".container.wildcard").unwrap(),
        h2: Selector::parse("h2").unwrap(),
        timer: Selector::parse("[data-start][data-end]").unwrap(),
        next_map: Selector::parse(".curmap-next-maps .curmap-next-map h4").unwrap(),
    })
}

async fn fetch_current_map_html(transport: &dyn HttpTransport) -> Result<String, AppError> {
    let resp = transport.get(ALS_CURRENT_MAP_URL).await?;
    if resp.status == 429 {
        return Err(AppError::rate_limited(
            "地图来源触发限流（HTTP 429），请稍后重试或直接打开原站查看。",
            resp.retry_after_s,
        ));
    }
    if resp.status == 401 || resp.status == 403 || is_verification_interstitial(&resp.body) {
        return Err(AppError::new(
            ErrorCode::VerificationRequired,
            "地图来源返回验证或访问限制，请打开原站查看当前轮换。",
        ));
    }
    if resp.status >= 400 {
        return Err(AppError::new(
            ErrorCode::SourceChanged,
            format!("地图来源返回异常状态（HTTP {}）。", resp.status),
        ));
    }
    Ok(resp.body)
}

pub async fn fetch_map_rotation(
    transport: &dyn HttpTransport,
    mode: RotationMode,
    now_utc: DateTime<Utc>,
) -> Result<MapRotationSnapshot, AppError> {
    let body = fetch_current_map_html(transport).await?;
    Ok(parse_als_current_map_html(&body, mode, now_utc))
}

/// Fetches ALS `/current-map` ONCE and parses both BR Ranked and BR Pubs from a single DOM tree.
pub async fn fetch_all_rotations_html(
    transport: &dyn HttpTransport,
    now_utc: DateTime<Utc>,
) -> Result<Vec<MapRotationSnapshot>, AppError> {
    let body = fetch_current_map_html(transport).await?;
    Ok(parse_als_all_rotations_html(&body, now_utc))
}

pub fn parse_als_all_rotations_html(
    html: &str,
    now_utc: DateTime<Utc>,
) -> Vec<MapRotationSnapshot> {
    let fetched_at_utc = now_utc.to_rfc3339();
    let doc = Html::parse_document(html);
    vec![
        parse_mode_from_doc(&doc, RotationMode::BrRanked, now_utc, &fetched_at_utc),
        parse_mode_from_doc(&doc, RotationMode::BrPubs, now_utc, &fetched_at_utc),
    ]
}

/// Parses ALS `/current-map` HTML with strict mode isolation:
/// BR Pubs data is NEVER copied into BR Ranked and vice versa.
pub fn parse_als_current_map_html(
    html: &str,
    mode: RotationMode,
    now_utc: DateTime<Utc>,
) -> MapRotationSnapshot {
    let fetched_at_utc = now_utc.to_rfc3339();
    let doc = Html::parse_document(html);
    parse_mode_from_doc(&doc, mode, now_utc, &fetched_at_utc)
}

fn parse_mode_from_doc(
    doc: &Html,
    mode: RotationMode,
    now_utc: DateTime<Utc>,
    fetched_at_utc: &str,
) -> MapRotationSnapshot {
    let sel = selectors();
    let matched_card = doc
        .select(&sel.card)
        .find(|card| card_matches_mode(*card, mode, sel));

    let Some(card) = matched_card else {
        return MapRotationSnapshot {
            mode,
            status: RotationStatus::Unavailable,
            current_map: None,
            event_name: None,
            asset_url: None,
            next_map: None,
            next_asset_url: None,
            start_utc: None,
            end_utc: None,
            source: SourceId::ApexLegendsStatus,
            source_label: "Apex Legends Status".into(),
            source_url: ALS_CURRENT_MAP_URL.into(),
            fetched_at_utc: fetched_at_utc.to_string(),
            stale: false,
            message: Some(format!(
                "来源页面未提供 {} 轮换数据，不跨模式复用其他队列地图。",
                mode.label()
            )),
        };
    };

    let cont_sel = match mode {
        RotationMode::BrRanked => &sel.container_ranked,
        RotationMode::BrPubs => &sel.container_pubs,
        RotationMode::Ltm => &sel.container_ltm,
        RotationMode::Wildcard => &sel.container_wildcard,
    };
    let container = card.select(cont_sel).next();

    let current_map = container
        .and_then(|c| c.select(&sel.h2).next())
        .map(|el| el.text().collect::<String>().trim().to_string())
        .filter(|s| !s.is_empty());

    // Extract explicit UTC Unix timestamps from data-start / data-end (preferred) or data-tz
    let (start_ts, end_ts) = if let Some(t_el) = card.select(&sel.timer).next() {
        let s = t_el
            .value()
            .attr("data-start")
            .and_then(|v| v.trim().parse::<i64>().ok());
        let e = t_el
            .value()
            .attr("data-end")
            .and_then(|v| v.trim().parse::<i64>().ok());
        (s, e)
    } else {
        (None, None)
    };

    let start_dt = start_ts.and_then(|s| Utc.timestamp_opt(s, 0).single());
    let end_dt = end_ts.and_then(|e| Utc.timestamp_opt(e, 0).single());

    let next_map = card
        .select(&sel.next_map)
        .next()
        .map(|el| el.text().collect::<String>().trim().to_string())
        .filter(|s| !s.is_empty());

    let (status, stale, message) = match (&current_map, end_dt) {
        (None, _) => (
            RotationStatus::Unavailable,
            false,
            Some("未能从来源页面解析出当前地图名称。".into()),
        ),
        (Some(_), None) => (
            RotationStatus::Active,
            false,
            Some("来源未提供明确的 UTC 切换时间，已停止倒计时显示。".into()),
        ),
        (Some(_), Some(end)) if now_utc >= end => (
            RotationStatus::Expired,
            true,
            Some("本轮地图时间已到达切换点，等待来源更新（不按固定周期推演下一张图）。".into()),
        ),
        (Some(_), Some(_)) => (RotationStatus::Active, false, None),
    };

    MapRotationSnapshot {
        mode,
        status,
        current_map,
        event_name: None,
        asset_url: None,
        next_map,
        next_asset_url: None,
        start_utc: start_dt.map(|d| d.to_rfc3339()),
        end_utc: end_dt.map(|d| d.to_rfc3339()),
        source: SourceId::ApexLegendsStatus,
        source_label: "Apex Legends Status".into(),
        source_url: ALS_CURRENT_MAP_URL.into(),
        fetched_at_utc: fetched_at_utc.to_string(),
        stale,
        message,
    }
}

fn card_matches_mode(card: ElementRef<'_>, mode: RotationMode, sel: &MapSelectors) -> bool {
    let onclick = card.value().attr("onclick").unwrap_or_default();
    let heading = card
        .select(&sel.h2)
        .next()
        .map(|el| el.text().collect::<String>().trim().to_ascii_lowercase())
        .unwrap_or_default();

    match mode {
        RotationMode::BrRanked => {
            onclick.contains("/current-map/battle_royale/ranked") || heading == "br ranked"
        }
        RotationMode::BrPubs => {
            onclick.contains("/current-map/battle_royale/pubs") || heading == "br pubs"
        }
        RotationMode::Ltm => onclick.contains("/current-map/mixtape") || heading == "mixtape",
        RotationMode::Wildcard => {
            onclick.contains("/current-map/wildcard") || heading == "freestyle"
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SYNTHETIC_MAP_HTML: &str = r#"
    <html><body>
      <div class="curmap-overview-card" onclick="location.href = '/current-map/battle_royale/pubs';">
        <h2>BR Pubs</h2>
        <div class="container sdcat">
          <h2>Storm Point</h2>
          <div id="timer" data-start="1798702200" data-end="1798707600"></div>
        </div>
        <div class="curmap-next-maps">
          <div class="curmap-next-map"><h4>E-District</h4></div>
        </div>
      </div>
      <div class="curmap-overview-card" onclick="location.href = '/current-map/battle_royale/ranked';">
        <h2>BR Ranked</h2>
        <div class="container brranked">
          <h2>World's Edge</h2>
          <div id="timer" data-start="1798702200" data-end="1798718400"></div>
        </div>
        <div class="curmap-next-maps">
          <div class="curmap-next-map"><h4>Storm Point</h4></div>
        </div>
      </div>
    </body></html>
    "#;

    #[test]
    fn t19_separates_pubs_and_ranked_and_handles_expiry_and_missing_tz() {
        let now_active = Utc.timestamp_opt(1798703000, 0).unwrap();
        let pubs = parse_als_current_map_html(SYNTHETIC_MAP_HTML, RotationMode::BrPubs, now_active);
        let ranked =
            parse_als_current_map_html(SYNTHETIC_MAP_HTML, RotationMode::BrRanked, now_active);

        assert_eq!(pubs.current_map.as_deref(), Some("Storm Point"));
        assert_eq!(pubs.next_map.as_deref(), Some("E-District"));
        assert_eq!(pubs.status, RotationStatus::Active);

        assert_eq!(ranked.current_map.as_deref(), Some("World's Edge"));
        assert_eq!(ranked.next_map.as_deref(), Some("Storm Point"));
        assert_eq!(ranked.status, RotationStatus::Active);

        // Exact boundary / expired stops countdown without extrapolating next rotation
        let now_expired = Utc.timestamp_opt(1798718400, 0).unwrap();
        let exp =
            parse_als_current_map_html(SYNTHETIC_MAP_HTML, RotationMode::BrRanked, now_expired);
        assert_eq!(exp.status, RotationStatus::Expired);
        assert!(exp.stale);

        // Pubs-only page must NOT populate Ranked
        let pubs_only = r#"
        <html><body>
          <div class="curmap-overview-card" onclick="location.href = '/current-map/battle_royale/pubs';">
            <h2>BR Pubs</h2>
            <div class="container sdcat"><h2>Olympus</h2></div>
          </div>
        </body></html>"#;
        let ranked_missing =
            parse_als_current_map_html(pubs_only, RotationMode::BrRanked, now_active);
        assert_eq!(ranked_missing.status, RotationStatus::Unavailable);
        assert_eq!(ranked_missing.current_map, None);

        // Missing timestamps -> no end_utc, explicit message
        let pubs_no_tz = parse_als_current_map_html(pubs_only, RotationMode::BrPubs, now_active);
        assert_eq!(pubs_no_tz.current_map.as_deref(), Some("Olympus"));
        assert_eq!(pubs_no_tz.end_utc, None);
        assert!(pubs_no_tz.message.is_some());

        // Single-parse helper returns both BR Ranked and BR Pubs
        let both = parse_als_all_rotations_html(SYNTHETIC_MAP_HTML, now_active);
        assert_eq!(both.len(), 2);
        assert_eq!(both[0].mode, RotationMode::BrRanked);
        assert_eq!(both[0].current_map.as_deref(), Some("World's Edge"));
        assert_eq!(both[1].mode, RotationMode::BrPubs);
        assert_eq!(both[1].current_map.as_deref(), Some("Storm Point"));
    }
}
