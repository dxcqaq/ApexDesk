use serde::Deserialize;

use crate::domain::{
    CardOrigin, DataNamespace, EvidenceItem, History, LookupKind, LookupRequest,
    PageObservationTotals, Platform, PlayerRef, RankedCard, SampleCatalog, SampleProfileSummary,
    Snapshot, SourceId, SquadStatus, Teammates, SCHEMA_VERSION,
};
use crate::error::AppError;
use crate::metrics::{compute_window_metrics, DEFAULT_RECENT_WINDOW};

const PACKAGED_SAMPLES_JSON: &str = include_str!("../../../samples/pc-ranked.json");

#[derive(Debug, Deserialize)]
struct RawSampleFile {
    observed_date_beijing: String,
    season: u32,
    split: u32,
    platform: String,
    profiles: Vec<RawSampleProfile>,
}

#[derive(Debug, Deserialize)]
struct RawSampleProfile {
    name: String,
    profile_key: String,
    rank: String,
    current_rp: u32,
    history_url: String,
    squad_url: String,
    veryapex_uid_verified: Option<String>,
    cards: u32,
    ranked_cards: u32,
    with_damage: u32,
    squad_status: String,
    recent: Vec<RawSampleCard>,
}

#[derive(Debug, Deserialize)]
struct RawSampleCard {
    row: u32,
    legend: String,
    duration_s: Option<u32>,
    rp_delta: i32,
    rp_after: u32,
    damage: Option<u32>,
    kills: Option<u32>,
    teammates: Option<Vec<String>>,
}

pub struct FixtureProvider {
    raw: RawSampleFile,
}

impl FixtureProvider {
    pub fn load_packaged() -> Result<Self, AppError> {
        let raw: RawSampleFile = serde_json::from_str(PACKAGED_SAMPLES_JSON)
            .map_err(|_| AppError::invalid_input("内置离线样本文件格式损坏。"))?;
        if raw.platform != "PC" {
            return Err(AppError::invalid_input("内置离线样本平台标识非 PC。"));
        }
        Ok(Self { raw })
    }

    pub fn catalog(&self) -> SampleCatalog {
        let mut total_recent_records = 0u32;
        let mut total_recent_with_damage = 0u32;
        let mut total_recent_with_teammates = 0u32;
        let mut total_observed_cards = 0u32;
        let mut total_observed_ranked_cards = 0u32;
        let mut total_observed_with_damage = 0u32;

        let profiles = self
            .raw
            .profiles
            .iter()
            .map(|p| {
                let rc = p.recent.len() as u32;
                let rd = p.recent.iter().filter(|c| c.damage.is_some()).count() as u32;
                let rt = p.recent.iter().filter(|c| c.teammates.is_some()).count() as u32;
                total_recent_records += rc;
                total_recent_with_damage += rd;
                total_recent_with_teammates += rt;
                total_observed_cards += p.cards;
                total_observed_ranked_cards += p.ranked_cards;
                total_observed_with_damage += p.with_damage;

                SampleProfileSummary {
                    display_name: p.name.clone(),
                    profile_key: p.profile_key.clone(),
                    verified_uid: p.veryapex_uid_verified.clone(),
                    rank: p.rank.clone(),
                    current_rp: p.current_rp,
                    recent_count: rc,
                    recent_with_damage: rd,
                    total_cards: p.cards,
                    ranked_cards: p.ranked_cards,
                    with_damage: p.with_damage,
                    squad_status: parse_squad_status(&p.squad_status),
                }
            })
            .collect::<Vec<_>>();

        SampleCatalog {
            observed_date_beijing: self.raw.observed_date_beijing.clone(),
            season: self.raw.season,
            split: self.raw.split,
            platform: Platform::Pc,
            total_profiles: profiles.len() as u32,
            total_recent_records,
            total_recent_with_damage,
            total_recent_with_teammates,
            total_observed_cards,
            total_observed_ranked_cards,
            total_observed_with_damage,
            profiles,
        }
    }

    pub fn lookup(&self, req: &LookupRequest) -> Result<Snapshot, AppError> {
        let query_lower = req.query.to_lowercase();
        let matched = self.raw.profiles.iter().find(|p| match req.kind {
            LookupKind::EaName => {
                p.name.to_lowercase() == query_lower || p.profile_key == req.query
            }
            LookupKind::AlsProfileKey => p.profile_key == req.query,
            LookupKind::VerifiedUid => {
                p.veryapex_uid_verified.as_deref() == Some(req.query.as_str())
                    || p.profile_key == req.query
            }
        });

        let Some(profile) = matched else {
            return Err(AppError::not_found(format!(
                "离线演示样本中未找到“{}”。离线样本仅包含 9 名固定 PC 实测档案，可从演示列表选择或切换至在线/手动导入。",
                req.query
            )));
        };

        Ok(self.to_snapshot(profile, &req.request_id))
    }

    pub fn all_snapshots(&self) -> Vec<Snapshot> {
        self.raw
            .profiles
            .iter()
            .enumerate()
            .map(|(idx, p)| self.to_snapshot(p, &format!("sample-all-{idx}")))
            .collect()
    }

    fn to_snapshot(&self, p: &RawSampleProfile, request_id: &str) -> Snapshot {
        let squad_status = parse_squad_status(&p.squad_status);
        let cards: Vec<RankedCard> = p
            .recent
            .iter()
            .map(|r| {
                // Sample has teammates: null; never invent per-match names!
                let teammates = match squad_status {
                    SquadStatus::Hidden => Teammates::Hidden,
                    _ => Teammates::Unknown,
                };
                RankedCard {
                    source_match_id: None,
                    display_order: r.row,
                    ended_at_utc: None,
                    observed_label: None,
                    duration_s: r.duration_s,
                    map: None,
                    legend: Some(r.legend.clone()),
                    legend_icon_url: None,
                    party: None,
                    rp_delta: r.rp_delta,
                    rp_after: Some(r.rp_after),
                    damage: r.damage,
                    kills: r.kills,
                    wins: None,
                    weapon_damage_notes: Vec::new(),
                    teammates,
                    origin: CardOrigin::SampleFixture,
                }
            })
            .collect();

        let history = if p.ranked_cards == 0 && cards.is_empty() {
            History::EmptySplit {
                reason: format!(
                    "采样日（{}）该账号在 S{} 第 {} 赛段暂无已记录排位对局。",
                    self.raw.observed_date_beijing, self.raw.season, self.raw.split
                ),
            }
        } else {
            History::Recorded {
                cards: cards.clone(),
                page_totals: Some(PageObservationTotals {
                    total_cards: p.cards,
                    ranked_cards: p.ranked_cards,
                    with_damage: p.with_damage,
                }),
            }
        };

        let metrics =
            compute_window_metrics(&cards, Some(p.current_rp), Some(DEFAULT_RECENT_WINDOW));
        let metrics_all = compute_window_metrics(&cards, Some(p.current_rp), None);

        let mut warnings = Vec::new();
        if let Some(gap) = &metrics.rp_gap_warning {
            warnings.push(gap.clone());
        }
        if p.ranked_cards > cards.len() as u32 {
            warnings.push(format!(
                "离线样本仅保留最近 {} 条明细；原页实测共观察到 {} 张排位卡（其中 {} 张含独立 Damage 字段），两者口径独立展示。",
                cards.len(),
                p.ranked_cards,
                p.with_damage
            ));
        }

        let evidence = vec![
            EvidenceItem {
                module: "profile".into(),
                source: SourceId::SampleFixture,
                source_label: "离线样本（Apex Legends Status 实测）".into(),
                source_url: Some(p.history_url.clone()),
                fetched_at_utc: None,
                observed_date_beijing: Some(self.raw.observed_date_beijing.clone()),
                cached_at_utc: None,
                acquisition: "sample_fixture".into(),
                stale: false,
            },
            EvidenceItem {
                module: "history".into(),
                source: SourceId::SampleFixture,
                source_label: "离线样本（最近最多 5 条排位明细）".into(),
                source_url: Some(p.history_url.clone()),
                fetched_at_utc: None,
                observed_date_beijing: Some(self.raw.observed_date_beijing.clone()),
                cached_at_utc: None,
                acquisition: "sample_fixture".into(),
                stale: false,
            },
            EvidenceItem {
                module: "squad".into(),
                source: SourceId::SampleFixture,
                source_label: "离线样本（Squad 页状态）".into(),
                source_url: Some(p.squad_url.clone()),
                fetched_at_utc: None,
                observed_date_beijing: Some(self.raw.observed_date_beijing.clone()),
                cached_at_utc: None,
                acquisition: "sample_fixture".into(),
                stale: false,
            },
        ];

        Snapshot {
            schema_version: SCHEMA_VERSION,
            request_id: request_id.to_string(),
            namespace: DataNamespace::Sample,
            player: PlayerRef {
                source: SourceId::SampleFixture,
                platform: Platform::Pc,
                profile_key: p.profile_key.clone(),
                display_name: p.name.clone(),
                verified_uid: p.veryapex_uid_verified.clone(),
            },
            season: Some(self.raw.season),
            split: Some(self.raw.split),
            rank: Some(p.rank.clone()),
            current_rp: Some(p.current_rp),
            current_legend: cards.first().and_then(|c| c.legend.clone()),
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
            account_badges: Vec::new(),
            legend_badges: Vec::new(),
            equipped_trackers: Vec::new(),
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
        }
    }
}

fn parse_squad_status(raw: &str) -> SquadStatus {
    match raw {
        "hidden" => SquadStatus::Hidden,
        "no_records" => SquadStatus::NoRecords,
        _ => SquadStatus::Unknown,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::DataMode;

    fn req(query: &str, kind: LookupKind) -> LookupRequest {
        LookupRequest {
            request_id: "t".into(),
            query: query.into(),
            kind,
            platform: Platform::Pc,
            mode: DataMode::Sample,
            refresh: false,
        }
    }

    #[test]
    fn t01_all_nine_samples_deserialize_and_match_baseline() {
        let provider = FixtureProvider::load_packaged().unwrap();
        let cat = provider.catalog();
        assert_eq!(cat.total_profiles, 9);
        assert_eq!(cat.total_recent_records, 36);
        assert_eq!(cat.total_recent_with_damage, 14);
        assert_eq!(cat.total_recent_with_teammates, 0);
        assert_eq!(cat.total_observed_cards, 325);
        assert_eq!(cat.total_observed_ranked_cards, 249);
        assert_eq!(cat.total_observed_with_damage, 95);

        let all = provider.all_snapshots();
        assert_eq!(all.len(), 9);
        for snap in &all {
            assert_eq!(snap.namespace, DataNamespace::Sample);
            for card in snap.history.cards() {
                assert!(card.ended_at_utc.is_none());
                assert!(!matches!(card.teammates, Teammates::Named { .. }));
            }
        }
    }

    #[test]
    fn t02_to_t09_exact_sample_assertions() {
        let p = FixtureProvider::load_packaged().unwrap();

        // T02 Rudy Greyrat
        let rudy = p.lookup(&req("Rudy Greyrat", LookupKind::EaName)).unwrap();
        assert_eq!(rudy.metrics.window_size, 4);
        assert_eq!(rudy.metrics.damage.total, Some(1185));
        assert_eq!(rudy.metrics.net_rp_delta, -101);
        let rudy_dmgs: Vec<Option<u32>> = rudy.history.cards().iter().map(|c| c.damage).collect();
        assert_eq!(rudy_dmgs, vec![Some(193), Some(649), Some(115), Some(228)]);

        // T03 CS + verified UID
        let cs = p
            .lookup(&req("1004612662532", LookupKind::VerifiedUid))
            .unwrap();
        assert_eq!(cs.player.display_name, "CS");
        assert_eq!(cs.metrics.window_size, 5);
        assert_eq!(cs.metrics.damage.total, Some(2658));
        assert_eq!(cs.metrics.net_rp_delta, -22);

        // T04 bunball by name and profile_key
        let b1 = p.lookup(&req("bunball", LookupKind::EaName)).unwrap();
        let b2 = p
            .lookup(&req("1009365325056", LookupKind::AlsProfileKey))
            .unwrap();
        assert_eq!(b1.player.profile_key, b2.player.profile_key);
        assert_eq!(b1.metrics.window_size, 2);
        assert_eq!(b1.metrics.net_rp_delta, 340);
        assert_eq!(b1.metrics.damage.average, None);
        assert_eq!(b1.history.cards()[1].duration_s, None);

        // T05 我想气死你呢 -> EmptySplit, NOT NotFound
        let empty = p.lookup(&req("我想气死你呢", LookupKind::EaName)).unwrap();
        assert_eq!(empty.current_rp, Some(5750));
        assert_eq!(empty.rank.as_deref(), Some("黄金 IV"));
        assert!(matches!(empty.history, History::EmptySplit { .. }));

        // T06 Drpepper-oishii
        let dr = p
            .lookup(&req("Drpepper-oishii", LookupKind::EaName))
            .unwrap();
        assert_eq!(dr.metrics.net_rp_delta, 269);
        assert_eq!(dr.metrics.damage.total, Some(3479));
        assert_eq!(dr.metrics.damage.average, Some(696));
        assert_eq!(dr.metrics.kills.total, Some(4));
        assert_eq!(dr.metrics.damage.max, Some(1481));

        // T07 Sweat RES
        let sweat = p.lookup(&req("Sweat RES", LookupKind::EaName)).unwrap();
        assert_eq!(sweat.current_rp, Some(13272));
        assert_eq!(sweat.history.cards()[0].rp_after, Some(13050));
        assert_eq!(sweat.metrics.damage.known_count, 0);
        if let History::Recorded { page_totals, .. } = &sweat.history {
            let pt = page_totals.as_ref().unwrap();
            assert_eq!(pt.with_damage, 3);
            assert_eq!(pt.ranked_cards, 105);
        } else {
            panic!("expected recorded history");
        }

        // T08 KZ39 & miu_xvx
        for name in ["KZ39", "miu_xvx"] {
            let s = p.lookup(&req(name, LookupKind::EaName)).unwrap();
            assert_eq!(s.metrics.damage.known_count, 0);
            assert_eq!(s.squad_status, SquadStatus::Hidden);
            for card in s.history.cards() {
                assert!(!matches!(card.teammates, Teammates::Named { .. }));
            }
        }

        // T09 ButtSniffer 17-digit profile_key + kills 0 vs null
        let butt = p
            .lookup(&req("76561199235517291", LookupKind::AlsProfileKey))
            .unwrap();
        assert_eq!(butt.player.profile_key, "76561199235517291");
        assert_eq!(butt.history.cards()[0].kills, None);
        assert_eq!(butt.history.cards()[2].kills, Some(0));
    }
}
