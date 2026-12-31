use crate::domain::{
    DataNamespace, MetricAggregate, RankedCard, ShareReport, ShareReportRequest, ShareWindowMode,
    WindowMetrics,
};
use crate::error::AppError;

pub const DEFAULT_RECENT_WINDOW: usize = 5;

const MAX_SHARE_NAME_CHARS: usize = 128;
const MAX_SHARE_RANK_CHARS: usize = 64;

fn round_half_up_div(total: u64, denom: u64) -> u64 {
    debug_assert!(denom > 0);
    let q = total / denom;
    let r = total % denom;
    let round_up = u64::from(r >= denom - r);
    q.saturating_add(round_up)
}

/// Computes exact aggregate over non-null observations.
/// Explicit `0` values are included in the denominator; empty denominators return None.
/// Average uses overflow-free non-negative round-half-up integer arithmetic.
pub fn compute_aggregate<F>(cards: &[RankedCard], extractor: F) -> MetricAggregate
where
    F: Fn(&RankedCard) -> Option<u32>,
{
    let sample_count = cards.len() as u32;
    let mut known_count: u32 = 0;
    let mut total: u64 = 0;
    let mut max: u64 = 0;

    for card in cards {
        if let Some(v) = extractor(card) {
            let v64 = u64::from(v);
            if known_count == 0 || v64 > max {
                max = v64;
            }
            known_count += 1;
            total = total.saturating_add(v64);
        }
    }

    if known_count == 0 {
        MetricAggregate {
            known_count: 0,
            sample_count,
            total: None,
            average: None,
            max: None,
        }
    } else {
        let denom = u64::from(known_count);
        let average = round_half_up_div(total, denom);
        MetricAggregate {
            known_count,
            sample_count,
            total: Some(total),
            average: Some(average),
            max: Some(max),
        }
    }
}

/// Computes ranked window metrics from newest-first cards.
/// `max_window = Some(5)` computes the default `min(5, N)` window; `None` uses all visible cards.
pub fn compute_window_metrics(
    all_cards: &[RankedCard],
    current_rp: Option<u32>,
    max_window: Option<usize>,
) -> WindowMetrics {
    let take_len = match max_window {
        Some(limit) => all_cards.len().min(limit),
        None => all_cards.len(),
    };
    let slice = &all_cards[..take_len];
    let net_rp_delta: i64 = slice.iter().map(|c| i64::from(c.rp_delta)).sum();
    let damage = compute_aggregate(slice, |c| c.damage);
    let kills = compute_aggregate(slice, |c| c.kills);
    let rp_gap_warning = detect_rp_gap(slice, current_rp);

    WindowMetrics {
        window_size: take_len as u32,
        total_visible_cards: all_cards.len() as u32,
        net_rp_delta,
        damage,
        kills,
        rp_gap_warning,
    }
}

fn detect_rp_gap(cards: &[RankedCard], current_rp: Option<u32>) -> Option<String> {
    if cards.is_empty() {
        return None;
    }

    let profile_mismatch = match (current_rp, cards[0].rp_after) {
        (Some(profile_rp), Some(latest_after)) => profile_rp != latest_after,
        _ => false,
    };

    let mut adjacent_jump = false;
    for pair in cards.windows(2) {
        if let (Some(newer_after), Some(older_after)) = (pair[0].rp_after, pair[1].rp_after) {
            let expected_prev = i64::from(newer_after) - i64::from(pair[0].rp_delta);
            if expected_prev != i64::from(older_after) {
                adjacent_jump = true;
                break;
            }
        }
    }

    const MSG_PROFILE: &str = "当前档案 RP 与最近可见记录不一致，期间可能漏记或尚未同步";
    const MSG_ADJACENT: &str = "相邻记录赛后 RP 存在跳变，期间可能漏记对局";

    match (profile_mismatch, adjacent_jump) {
        (false, false) => None,
        (true, false) => Some(MSG_PROFILE.to_string()),
        (false, true) => Some(MSG_ADJACENT.to_string()),
        (true, true) => Some(format!("{MSG_PROFILE}；{MSG_ADJACENT}")),
    }
}

pub fn format_thousands(mut value: u64) -> String {
    if value == 0 {
        return "0".to_string();
    }
    let mut buf = [0u8; 26];
    let mut pos = buf.len();
    let mut group = 0u8;
    while value > 0 {
        if group == 3 {
            pos -= 1;
            buf[pos] = b',';
            group = 0;
        }
        pos -= 1;
        buf[pos] = b'0' + (value % 10) as u8;
        value /= 10;
        group += 1;
    }
    std::str::from_utf8(&buf[pos..])
        .expect("ASCII digits and commas are valid UTF-8")
        .to_owned()
}

pub fn format_signed_rp(delta: i64) -> String {
    if delta > 0 {
        format!("+{}", format_thousands(delta as u64))
    } else if delta < 0 {
        format!("−{}", format_thousands(delta.unsigned_abs()))
    } else {
        "0".to_string()
    }
}

fn sanitize_report_field(raw: &str, max_chars: usize) -> String {
    let mut out = String::with_capacity(raw.len().min(max_chars * 4));
    let mut count = 0usize;
    for ch in raw.trim().chars() {
        if ch.is_control() {
            continue;
        }
        if count >= max_chars {
            break;
        }
        out.push(ch);
        count += 1;
    }
    out.trim().to_string()
}

/// Generates both plain-text share copy and structured fields for local 1200x675 PNG rendering.
/// Strictly omits profile_key, verified_uid, teammates, source URLs, device paths, and query times.
pub fn build_share_report(req: &ShareReportRequest) -> Result<ShareReport, AppError> {
    let snapshot = &req.snapshot;
    let metrics = match req.window_mode {
        ShareWindowMode::Recent5 => &snapshot.metrics,
        ShareWindowMode::AllVisible => &snapshot.metrics_all,
    };

    if metrics.window_size == 0 {
        return Err(AppError::invalid_input(
            "当前窗口没有已记录排位，还不能生成战报。",
        ));
    }

    let player_label = if req.anonymous {
        "匿名玩家".to_string()
    } else {
        let cleaned = sanitize_report_field(&snapshot.player.display_name, MAX_SHARE_NAME_CHARS);
        if cleaned.is_empty() {
            "未知玩家".to_string()
        } else {
            cleaned
        }
    };

    let rank_label = snapshot
        .rank
        .as_deref()
        .map(|r| sanitize_report_field(r, MAX_SHARE_RANK_CHARS))
        .filter(|r| !r.is_empty())
        .unwrap_or_else(|| "段位未记录".to_string());

    let window_label = match req.window_mode {
        ShareWindowMode::Recent5 => format!("最近 {} 条排位", metrics.window_size),
        ShareWindowMode::AllVisible => format!("全部可见 {} 条排位", metrics.window_size),
    };

    let net_rp_label = format!("{} RP", format_signed_rp(metrics.net_rp_delta));

    let max_damage_label = match metrics.damage.max {
        Some(v) => format_thousands(v),
        None => "未记录".to_string(),
    };

    let avg_damage_label = match metrics.damage.average {
        Some(v) => format_thousands(v),
        None => "未记录".to_string(),
    };

    let damage_coverage_label = format!(
        "{}/{}",
        metrics.damage.known_count, metrics.damage.sample_count
    );

    let kills_label = match metrics.kills.total {
        Some(v) => format!(
            "{}（覆盖 {}/{}）",
            format_thousands(v),
            metrics.kills.known_count,
            metrics.kills.sample_count
        ),
        None => format!("未记录（0/{}）", metrics.kills.sample_count),
    };

    let origin_badge = match snapshot.namespace {
        DataNamespace::Sample => "离线样本".to_string(),
        DataNamespace::ManualImport => "用户手动导入".to_string(),
        DataNamespace::Live => "公开来源记录".to_string(),
    };

    let disclaimer = "仅统计已记录排位，未含账号编号、队友与查询时间".to_string();

    let text = format!(
        "{player_label} · {rank_label} ｜{window_label} {net_rp_label} ｜最高伤害 {max_damage_label} ｜伤害覆盖 {damage_coverage_label} ｜{origin_badge}"
    );

    Ok(ShareReport {
        text,
        player_label,
        rank_label,
        window_label,
        net_rp_label,
        max_damage_label,
        avg_damage_label,
        damage_coverage_label,
        kills_label,
        origin_badge,
        disclaimer,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{
        CardOrigin, History, Platform, PlayerRef, Snapshot, SourceId, SquadStatus, Teammates,
        SCHEMA_VERSION,
    };

    fn make_card(
        order: u32,
        rp_delta: i32,
        rp_after: Option<u32>,
        damage: Option<u32>,
        kills: Option<u32>,
    ) -> RankedCard {
        RankedCard {
            source_match_id: None,
            display_order: order,
            ended_at_utc: None,
            observed_label: None,
            duration_s: Some(600),
            map: None,
            legend: Some("Bangalore".into()),
            legend_icon_url: None,
            party: None,
            rp_delta,
            rp_after,
            damage,
            kills,
            wins: None,
            weapon_damage_notes: vec![],
            teammates: Teammates::Unknown,
            origin: CardOrigin::SampleFixture,
        }
    }

    #[test]
    fn t10_zero_null_300_damage_aggregate() {
        let cards = vec![
            make_card(1, 10, Some(1000), Some(0), Some(0)),
            make_card(2, -10, Some(990), None, None),
            make_card(3, 50, Some(1000), Some(300), Some(2)),
        ];
        let agg = compute_aggregate(&cards, |c| c.damage);
        assert_eq!(agg.known_count, 2);
        assert_eq!(agg.sample_count, 3);
        assert_eq!(agg.total, Some(300));
        assert_eq!(agg.average, Some(150));
        assert_eq!(agg.max, Some(300));

        // All null -> None total/avg/max
        let all_null = vec![make_card(1, 10, Some(1000), None, None)];
        let empty_agg = compute_aggregate(&all_null, |c| c.damage);
        assert_eq!(empty_agg.known_count, 0);
        assert_eq!(empty_agg.total, None);
        assert_eq!(empty_agg.average, None);
        assert_eq!(empty_agg.max, None);
    }

    #[test]
    fn t18_anonymous_share_omits_name_uid_and_paths() {
        let cards = vec![
            make_card(1, 349, Some(12264), Some(1481), Some(3)),
            make_card(2, -48, Some(11915), Some(307), Some(0)),
            make_card(3, 47, Some(11963), Some(1405), Some(1)),
            make_card(4, -31, Some(11916), Some(211), Some(0)),
            make_card(5, -48, Some(11947), Some(75), Some(0)),
        ];
        let metrics = compute_window_metrics(&cards, Some(12264), Some(5));
        let metrics_all = compute_window_metrics(&cards, Some(12264), None);
        let snap = Snapshot {
            schema_version: SCHEMA_VERSION,
            request_id: "req-1".into(),
            namespace: DataNamespace::Sample,
            player: PlayerRef {
                source: SourceId::SampleFixture,
                platform: Platform::Pc,
                profile_key: "1007501678102".into(),
                display_name: "Drpepper-oishii".into(),
                verified_uid: Some("1007501678102".into()),
            },
            season: Some(31),
            split: Some(2),
            rank: Some("钻石 IV".into()),
            current_rp: Some(12264),
            current_legend: Some("Bangalore".into()),
            avatar_url: None,
            club_tag: None,
            rank_img_url: None,
            rank_top_percent: None,
            rank_global_pos: None,
            rank_global_percent: None,
            ladder_pos: None,
            legend_banner_url: None,
            legend_icon_url: None,
            account_level: None,
            prestige_level: None,
            level_progress_pct: None,
            realtime: None,
            ban_status: None,
            cosmetics: None,
            account_badges: vec![],
            legend_badges: vec![],
            equipped_trackers: vec![],
            all_legends: vec![],
            career_totals: None,
            ranked_overview: None,
            grind_sessions: vec![],
            ranked_legends: vec![],
            party_breakdown: vec![],
            split_finishes: vec![],
            live_squad: None,
            observed_teammates: vec![],
            apex_ranked_slug: None,
            history: History::Recorded {
                cards,
                page_totals: None,
            },
            squad_status: SquadStatus::Hidden,
            metrics,
            metrics_all,
            evidence: vec![],
            warnings: vec![],
        };

        let report = build_share_report(&ShareReportRequest {
            snapshot: snap,
            anonymous: true,
            window_mode: ShareWindowMode::Recent5,
        })
        .unwrap();

        assert_eq!(
            report.text,
            "匿名玩家 · 钻石 IV ｜最近 5 条排位 +269 RP ｜最高伤害 1,481 ｜伤害覆盖 5/5 ｜离线样本"
        );
        assert!(!report.text.contains("Drpepper-oishii"));
        assert!(!report.text.contains("1007501678102"));
        assert!(!report.text.contains("https://"));
    }

    #[test]
    fn large_damage_values_do_not_overflow_u64() {
        assert_eq!(round_half_up_div(u64::MAX, 1), u64::MAX);
        assert_eq!(round_half_up_div(u64::MAX, 2), (u64::MAX / 2) + 1);
        assert_eq!(round_half_up_div(u64::MAX - 1, 2), u64::MAX / 2);
        assert_eq!(round_half_up_div(u64::MAX, 3), u64::MAX / 3);
        assert_eq!(round_half_up_div(u64::MAX - 1, 3), u64::MAX / 3);
        assert_eq!(round_half_up_div(u64::MAX, u64::MAX), 1);
        assert_eq!(round_half_up_div(u64::MAX - 1, u64::MAX), 1);

        let extreme_cards = vec![
            make_card(1, 0, None, Some(u32::MAX), Some(u32::MAX)),
            make_card(2, 0, None, Some(u32::MAX), Some(u32::MAX)),
            make_card(3, 0, None, Some(u32::MAX - 1), Some(0)),
        ];
        let agg = compute_aggregate(&extreme_cards, |c| c.damage);
        assert_eq!(agg.known_count, 3);
        assert_eq!(agg.total, Some(u64::from(u32::MAX) * 3 - 1));
        assert_eq!(agg.average, Some(u64::from(u32::MAX)));
        assert_eq!(agg.max, Some(u64::from(u32::MAX)));
    }

    #[test]
    fn detect_rp_gap_reports_profile_and_adjacent_mismatches() {
        let clean = vec![
            make_card(1, 50, Some(1050), None, None),
            make_card(2, 10, Some(1000), None, None),
        ];
        assert_eq!(detect_rp_gap(&clean, Some(1050)), None);

        let profile_only = detect_rp_gap(&clean, Some(1100)).unwrap();
        assert!(profile_only.contains("当前档案 RP"));
        assert!(!profile_only.contains("；"));

        let jump = vec![
            make_card(1, 50, Some(1050), None, None),
            make_card(2, 10, Some(900), None, None),
        ];
        let adj_only = detect_rp_gap(&jump, Some(1050)).unwrap();
        assert!(adj_only.contains("相邻记录赛后 RP"));
        assert!(!adj_only.contains("；"));

        let both = detect_rp_gap(&jump, Some(1200)).unwrap();
        assert!(both.contains("当前档案 RP"));
        assert!(both.contains("；"));
        assert!(both.contains("相邻记录赛后 RP"));
    }

    #[test]
    fn format_thousands_handles_boundaries_and_u64_max() {
        assert_eq!(format_thousands(0), "0");
        assert_eq!(format_thousands(7), "7");
        assert_eq!(format_thousands(999), "999");
        assert_eq!(format_thousands(1_000), "1,000");
        assert_eq!(format_thousands(12_345), "12,345");
        assert_eq!(format_thousands(1_234_567), "1,234,567");
        assert_eq!(format_thousands(u64::MAX), "18,446,744,073,709,551,615");
    }

    #[test]
    fn build_share_report_sanitizes_control_chars_and_bounds_lengths() {
        let cards = vec![make_card(1, 50, Some(1000), Some(1200), Some(4))];
        let metrics = compute_window_metrics(&cards, Some(1000), Some(5));
        let metrics_all = compute_window_metrics(&cards, Some(1000), None);
        let mut long_name = "Ace\r\n\x00".to_string();
        long_name.push_str(&"龙".repeat(200));
        let mut long_rank = "猎杀者\t\x1b".to_string();
        long_rank.push_str(&"I".repeat(100));

        let snap = Snapshot {
            schema_version: SCHEMA_VERSION,
            request_id: "req-sanitize".into(),
            namespace: DataNamespace::Sample,
            player: PlayerRef {
                source: SourceId::SampleFixture,
                platform: Platform::Pc,
                profile_key: "key".into(),
                display_name: long_name,
                verified_uid: None,
            },
            season: None,
            split: None,
            rank: Some(long_rank),
            current_rp: Some(1000),
            current_legend: None,
            avatar_url: None,
            club_tag: None,
            rank_img_url: None,
            rank_top_percent: None,
            rank_global_pos: None,
            rank_global_percent: None,
            ladder_pos: None,
            legend_banner_url: None,
            legend_icon_url: None,
            account_level: None,
            prestige_level: None,
            level_progress_pct: None,
            realtime: None,
            ban_status: None,
            cosmetics: None,
            account_badges: vec![],
            legend_badges: vec![],
            equipped_trackers: vec![],
            all_legends: vec![],
            career_totals: None,
            ranked_overview: None,
            grind_sessions: vec![],
            ranked_legends: vec![],
            party_breakdown: vec![],
            split_finishes: vec![],
            live_squad: None,
            observed_teammates: vec![],
            apex_ranked_slug: None,
            history: History::Recorded {
                cards,
                page_totals: None,
            },
            squad_status: SquadStatus::Hidden,
            metrics,
            metrics_all,
            evidence: vec![],
            warnings: vec![],
        };

        let report = build_share_report(&ShareReportRequest {
            snapshot: snap,
            anonymous: false,
            window_mode: ShareWindowMode::Recent5,
        })
        .unwrap();

        assert_eq!(report.player_label.chars().count(), MAX_SHARE_NAME_CHARS);
        assert!(!report.player_label.chars().any(char::is_control));
        assert_eq!(report.rank_label.chars().count(), MAX_SHARE_RANK_CHARS);
        assert!(!report.rank_label.chars().any(char::is_control));
    }
}
