use percent_encoding::{utf8_percent_encode, AsciiSet, CONTROLS};
use serde::{Deserialize, Serialize};
use url::Url;

use crate::error::AppError;

pub const SCHEMA_VERSION: u32 = 2;
pub const MAX_QUERY_CHARS: usize = 64;
pub const MAX_IMPORT_BYTES: usize = 128 * 1024;
pub const MAX_RECENT_QUERIES: usize = 20;

const PATH_SEGMENT_ENCODE_SET: &AsciiSet = &CONTROLS
    .add(b' ')
    .add(b'"')
    .add(b'#')
    .add(b'%')
    .add(b'/')
    .add(b'<')
    .add(b'>')
    .add(b'?')
    .add(b'`')
    .add(b'{')
    .add(b'}')
    .add(b'\\')
    .add(b'^')
    .add(b'|')
    .add(b'[')
    .add(b']');

pub fn encode_path_segment(value: &str) -> String {
    utf8_percent_encode(value, PATH_SEGMENT_ENCODE_SET).to_string()
}

pub fn validate_apexranked_slug(raw: &str) -> Result<&str, AppError> {
    let cleaned = raw.trim().trim_start_matches('/');
    if cleaned.is_empty()
        || cleaned.len() > 96
        || cleaned.chars().any(|c| {
            c.is_control()
                || c.is_whitespace()
                || matches!(c, '/' | '\\' | '?' | '#' | '"' | '&' | '%')
        })
        || cleaned.contains("..")
    {
        return Err(AppError::invalid_input("猎杀榜玩家路径非法。"));
    }
    Ok(cleaned)
}

const ALLOWED_MEDIA_HOSTS: &[&str] = &[
    "api.mozambiquehe.re",
    "apexlegendsstatus.com",
    "apexranked.com",
    "secure.download.dm.origin.com",
    "drop-assets.ea.com",
];

pub fn is_allowed_media_url(url: &str) -> bool {
    if url.is_empty() || url.bytes().any(|b| b.is_ascii_control()) {
        return false;
    }
    let Ok(parsed) = Url::parse(url) else {
        return false;
    };
    if parsed.scheme() != "https"
        || parsed.port().is_some()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return false;
    }
    let Some(host) = parsed.host_str() else {
        return false;
    };
    ALLOWED_MEDIA_HOSTS
        .iter()
        .any(|allowed| host.eq_ignore_ascii_case(allowed))
}

pub fn validate_bounded_id(label: &str, raw: &str, max_len: usize) -> Result<String, AppError> {
    if raw.chars().any(char::is_control) {
        return Err(AppError::invalid_input(format!(
            "{label}包含非法控制字符。"
        )));
    }
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::invalid_input(format!("{label}不能为空。")));
    }
    if trimmed.chars().count() > max_len {
        return Err(AppError::invalid_input(format!(
            "{label}长度超过 {max_len} 个字符上限。"
        )));
    }
    Ok(trimmed.to_string())
}

pub fn ascii_fast_eq_icase(a: &str, b: &str) -> bool {
    if a.is_ascii() && b.is_ascii() {
        a.eq_ignore_ascii_case(b)
    } else {
        a.to_lowercase() == b.to_lowercase()
    }
}

pub fn format_rank_zh(rank_name: &str, div: i32, ladder_pos: i32) -> Option<String> {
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
    let zh = if trimmed.eq_ignore_ascii_case("rookie") {
        "菜鸟"
    } else if trimmed.eq_ignore_ascii_case("bronze") {
        "青铜"
    } else if trimmed.eq_ignore_ascii_case("silver") {
        "白银"
    } else if trimmed.eq_ignore_ascii_case("gold") {
        "黄金"
    } else if trimmed.eq_ignore_ascii_case("platinum") {
        "白金"
    } else if trimmed.eq_ignore_ascii_case("diamond") {
        "钻石"
    } else if trimmed.eq_ignore_ascii_case("master") {
        return Some("大师".into());
    } else if trimmed.eq_ignore_ascii_case("apex predator") {
        if ladder_pos > 0 {
            return Some(format!("Apex 猎杀者 #{ladder_pos}"));
        }
        return Some("Apex 猎杀者".into());
    } else if trimmed.eq_ignore_ascii_case("unranked")
        || trimmed.eq_ignore_ascii_case("no game this split")
    {
        return Some("未定级".into());
    } else {
        return Some(trimmed.to_string());
    };
    if roman.is_empty() {
        Some(zh.to_string())
    } else {
        Some(format!("{zh} {roman}"))
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub enum Platform {
    #[serde(rename = "PC")]
    Pc,
    #[serde(rename = "PS4")]
    Ps4,
    #[serde(rename = "X1")]
    X1,
    #[serde(rename = "SWITCH")]
    Switch,
}

impl Platform {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Pc => "PC",
            Self::Ps4 => "PS4",
            Self::X1 => "X1",
            Self::Switch => "SWITCH",
        }
    }

    pub fn from_str_loose(s: &str) -> Self {
        let t = s.trim();
        if t.eq_ignore_ascii_case("PS4")
            || t.eq_ignore_ascii_case("PS5")
            || t.eq_ignore_ascii_case("PLAYSTATION")
        {
            Self::Ps4
        } else if t.eq_ignore_ascii_case("X1") || t.eq_ignore_ascii_case("XBOX") {
            Self::X1
        } else if t.eq_ignore_ascii_case("SWITCH") || t.eq_ignore_ascii_case("NSW") {
            Self::Switch
        } else {
            Self::Pc
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum LookupKind {
    EaName,
    AlsProfileKey,
    VerifiedUid,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum DataMode {
    Live,
    Sample,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum DataNamespace {
    Sample,
    Live,
    ManualImport,
}

impl DataNamespace {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Sample => "sample",
            Self::Live => "live",
            Self::ManualImport => "manual_import",
        }
    }

    pub fn from_db_str(s: &str) -> Option<Self> {
        match s {
            "sample" => Some(Self::Sample),
            "live" => Some(Self::Live),
            "manual_import" => Some(Self::ManualImport),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum SourceId {
    ApexLegendsStatus,
    #[serde(rename = "veryapex")]
    VeryApex,
    Tracker,
    ApexRanked,
    SampleFixture,
    ManualImport,
}

impl SourceId {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::ApexLegendsStatus => "apex_legends_status",
            Self::VeryApex => "veryapex",
            Self::Tracker => "tracker",
            Self::ApexRanked => "apex_ranked",
            Self::SampleFixture => "sample_fixture",
            Self::ManualImport => "manual_import",
        }
    }

    pub fn from_db_str(s: &str) -> Option<Self> {
        match s {
            "apex_legends_status" => Some(Self::ApexLegendsStatus),
            "veryapex" => Some(Self::VeryApex),
            "tracker" => Some(Self::Tracker),
            "apex_ranked" => Some(Self::ApexRanked),
            "sample_fixture" => Some(Self::SampleFixture),
            "manual_import" => Some(Self::ManualImport),
            _ => None,
        }
    }

    pub fn display_label(&self) -> &'static str {
        match self {
            Self::ApexLegendsStatus => "Apex Legends Status API",
            Self::VeryApex => "VeryApex",
            Self::Tracker => "Apex Tracker",
            Self::ApexRanked => "ApexRanked 猎杀榜",
            Self::SampleFixture => "离线样本",
            Self::ManualImport => "用户手动导入",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LookupRequest {
    pub request_id: String,
    pub query: String,
    pub kind: LookupKind,
    pub platform: Platform,
    pub mode: DataMode,
    #[serde(default)]
    pub refresh: bool,
}

impl LookupRequest {
    pub fn validate_and_normalize(&self) -> Result<Self, AppError> {
        let req_id = self.request_id.trim();
        if req_id.is_empty() || req_id.chars().count() > 64 || req_id.chars().any(char::is_control)
        {
            return Err(AppError::invalid_input("请求标识无效，请重试。"));
        }

        let trimmed = self.query.trim();
        if trimmed.is_empty() {
            return Err(AppError::invalid_input("请输入玩家 EA ID 或数字 UID。"));
        }
        if trimmed.chars().count() > MAX_QUERY_CHARS {
            return Err(AppError::invalid_input(format!(
                "输入过长，请控制在 {MAX_QUERY_CHARS} 个字符以内。"
            )));
        }
        if trimmed.chars().any(char::is_control) {
            return Err(AppError::invalid_input(
                "输入包含非法控制字符，请检查后重试。",
            ));
        }

        let lower = trimmed.to_ascii_lowercase();
        if lower.contains("://")
            || lower.starts_with("javascript:")
            || lower.starts_with("data:")
            || trimmed.contains('/')
            || trimmed.contains('\\')
            || trimmed.contains('?')
            || trimmed.contains('#')
            || trimmed.contains("..")
        {
            return Err(AppError::invalid_input(
                "仅支持玩家昵称或数字 UID，不接受网址、路径或特殊分隔符。",
            ));
        }

        match self.kind {
            LookupKind::AlsProfileKey | LookupKind::VerifiedUid => {
                if !trimmed.chars().all(|c| c.is_ascii_digit()) {
                    return Err(AppError::invalid_input(
                        "数字 UID 只能包含 0–9，若要查询昵称请切换为 EA ID。",
                    ));
                }
                if trimmed.len() > 32 {
                    return Err(AppError::invalid_input("数字编号长度超出允许范围。"));
                }
            }
            LookupKind::EaName => {}
        }

        Ok(Self {
            request_id: req_id.to_string(),
            query: trimmed.to_string(),
            kind: self.kind,
            platform: self.platform,
            mode: self.mode,
            refresh: self.refresh,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PlayerRef {
    pub source: SourceId,
    pub platform: Platform,
    pub profile_key: String,
    pub display_name: String,
    pub verified_uid: Option<String>,
}

impl PlayerRef {
    pub fn composite_key(&self, namespace: DataNamespace) -> String {
        format!(
            "{}:{}:{}:{}",
            namespace.as_str(),
            self.source.as_str(),
            self.platform.as_str(),
            self.profile_key
        )
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PlayerCandidate {
    pub source: SourceId,
    pub source_label: String,
    pub platform: Platform,
    pub profile_key: String,
    pub display_name: String,
    pub verified_uid: Option<String>,
    pub rank: Option<String>,
    pub current_rp: Option<u32>,
    pub updated_at: Option<String>,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TeammateRef {
    pub display_name: String,
    pub verified_uid: Option<String>,
    pub evidence_origin: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum Teammates {
    Unknown,
    Hidden,
    Named { members: Vec<TeammateRef> },
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CardOrigin {
    SampleFixture,
    LiveAls,
    LiveApexRanked,
    ManualImport,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WeaponDamageNote {
    pub label: String,
    pub value: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RankedCard {
    pub source_match_id: Option<String>,
    pub display_order: u32,
    pub ended_at_utc: Option<String>,
    #[serde(default)]
    pub observed_label: Option<String>,
    pub duration_s: Option<u32>,
    pub map: Option<String>,
    pub legend: Option<String>,
    #[serde(default)]
    pub legend_icon_url: Option<String>,
    #[serde(default)]
    pub party: Option<String>,
    pub rp_delta: i32,
    pub rp_after: Option<u32>,
    pub damage: Option<u32>,
    pub kills: Option<u32>,
    pub wins: Option<u32>,
    #[serde(default)]
    pub weapon_damage_notes: Vec<WeaponDamageNote>,
    pub teammates: Teammates,
    pub origin: CardOrigin,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PageObservationTotals {
    pub total_cards: u32,
    pub ranked_cards: u32,
    pub with_damage: u32,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum HistoryUnavailableReason {
    LazyLoaded,
    HtmlShell,
    VerificationRequired,
    RateLimited,
    Timeout,
    Offline,
    SourceChanged,
    LoginRequired,
    Unsupported,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum History {
    Recorded {
        cards: Vec<RankedCard>,
        page_totals: Option<PageObservationTotals>,
    },
    EmptySplit {
        reason: String,
    },
    Unavailable {
        reason_code: HistoryUnavailableReason,
        message: String,
    },
}

impl History {
    pub fn cards(&self) -> &[RankedCard] {
        match self {
            Self::Recorded { cards, .. } => cards,
            Self::EmptySplit { .. } | Self::Unavailable { .. } => &[],
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SquadStatus {
    Hidden,
    NoRecords,
    Unavailable,
    Available,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MetricAggregate {
    pub known_count: u32,
    pub sample_count: u32,
    pub total: Option<u64>,
    pub average: Option<u64>,
    pub max: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WindowMetrics {
    pub window_size: u32,
    pub total_visible_cards: u32,
    pub net_rp_delta: i64,
    pub damage: MetricAggregate,
    pub kills: MetricAggregate,
    pub rp_gap_warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct EvidenceItem {
    pub module: String,
    pub source: SourceId,
    pub source_label: String,
    pub source_url: Option<String>,
    pub fetched_at_utc: Option<String>,
    pub observed_date_beijing: Option<String>,
    pub cached_at_utc: Option<String>,
    pub acquisition: String,
    pub stale: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct EquippedTracker {
    pub label: String,
    pub value: String,
    #[serde(default)]
    pub top_percent: Option<String>,
    #[serde(default)]
    pub rank_pos: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RealtimePresence {
    pub is_online: bool,
    pub is_in_game: bool,
    pub state_text: String,
    pub party_full: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LegendCosmetics {
    pub skin: Option<String>,
    #[serde(default)]
    pub skin_rarity: Option<String>,
    pub frame: Option<String>,
    #[serde(default)]
    pub frame_rarity: Option<String>,
    pub pose: Option<String>,
    #[serde(default)]
    pub pose_rarity: Option<String>,
    pub intro: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct BadgeItem {
    pub name: String,
    pub value: i64,
    #[serde(default)]
    pub category: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct BanStatus {
    pub is_active: bool,
    pub remaining_seconds: u64,
    pub last_ban_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LegendSummaryCard {
    pub name: String,
    pub icon_url: Option<String>,
    pub banner_url: Option<String>,
    pub trackers: Vec<EquippedTracker>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CareerTotals {
    pub kills: Option<u64>,
    pub damage: Option<u64>,
    pub wins: Option<u64>,
    pub games_played: Option<u64>,
    #[serde(default)]
    pub headshots: Option<u64>,
    #[serde(default)]
    pub revives: Option<u64>,
    #[serde(default)]
    pub executions: Option<u64>,
    #[serde(default)]
    pub shield_damage: Option<u64>,
    pub kd: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RankedOverview {
    pub games_7d: Option<u32>,
    pub net_rp_7d: Option<i32>,
    pub best_game: Option<i32>,
    pub worst_game: Option<i32>,
    pub pred_buffer_rp: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GrindSession {
    pub started_label: String,
    pub games: u32,
    pub net_rp: i32,
    pub pos_neg_label: String,
    pub best_gain: i32,
    pub worst_loss: i32,
    pub length_label: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RankedLegendStat {
    pub legend: String,
    pub games: u32,
    pub share_label: String,
    pub net_rp: i32,
    pub avg_rp: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PartyStat {
    pub party: String,
    pub games: u32,
    pub share_label: String,
    pub net_rp: i32,
    pub avg_rp: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SplitFinish {
    pub split_label: String,
    pub rp: u32,
    pub position_label: String,
    pub last_seen_utc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LobbyMember {
    pub name: String,
    pub ladder_pos: Option<u32>,
    pub rp: u32,
    pub legend: Option<String>,
    pub squad_group: Option<u32>,
    #[serde(default)]
    pub profile_slug: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LiveSquadMatch {
    pub lobby_key: String,
    pub map_name: String,
    pub game_mode: String,
    pub match_sec: u32,
    pub squads_left: Option<u32>,
    pub pred_density: u32,
    pub difficulty_heat: u32,
    pub squadmates: Vec<LobbyMember>,
    pub other_lobby_preds: Vec<LobbyMember>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LiveLobby {
    pub key: String,
    pub game_mode: String,
    pub map_name: String,
    pub match_sec: u32,
    pub pred_density: u32,
    pub avg_ladder_pos: Option<f64>,
    pub difficulty_score: u32,
    pub difficulty_heat: u32,
    pub squads_left: Option<u32>,
    pub confirmed_stacks: u32,
    pub members: Vec<LobbyMember>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LiveLobbiesSnapshot {
    pub platform: Platform,
    pub generated_at: String,
    pub active_lobbies: u32,
    pub preds_in_match: u32,
    pub lobbies: Vec<LiveLobby>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SearchSuggestion {
    pub display_name: String,
    pub player_uid: Option<String>,
    pub platform: Platform,
    pub rp: Option<u32>,
    pub ladder_pos: Option<u32>,
    pub rank_name: Option<String>,
    pub legend: Option<String>,
    pub profile_slug: Option<String>,
    pub last_seen_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ServerRegionStatus {
    pub region: String,
    pub status: String,
    pub response_ms: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ServerGroupStatus {
    pub group_name: String,
    pub regions: Vec<ServerRegionStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ServerStatusSnapshot {
    pub groups: Vec<ServerGroupStatus>,
    pub fetched_at_utc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ObservedTeammate {
    pub teammate_name: String,
    pub platform: Platform,
    pub times_seen: u32,
    pub last_seen_utc: String,
    pub last_map: Option<String>,
    pub last_rp: Option<u32>,
    pub last_ladder_pos: Option<u32>,
    pub last_legend: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Snapshot {
    pub schema_version: u32,
    pub request_id: String,
    pub namespace: DataNamespace,
    pub player: PlayerRef,
    pub season: Option<u32>,
    pub split: Option<u32>,
    pub rank: Option<String>,
    pub current_rp: Option<u32>,
    pub current_legend: Option<String>,
    #[serde(default)]
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub club_tag: Option<String>,
    #[serde(default)]
    pub rank_img_url: Option<String>,
    #[serde(default)]
    pub rank_top_percent: Option<String>,
    #[serde(default)]
    pub rank_global_pos: Option<u64>,
    #[serde(default)]
    pub rank_global_percent: Option<String>,
    #[serde(default)]
    pub ladder_pos: Option<u32>,
    #[serde(default)]
    pub legend_banner_url: Option<String>,
    #[serde(default)]
    pub legend_icon_url: Option<String>,
    #[serde(default)]
    pub account_level: Option<u32>,
    #[serde(default)]
    pub prestige_level: Option<u32>,
    #[serde(default)]
    pub level_progress_pct: Option<u32>,
    #[serde(default)]
    pub realtime: Option<RealtimePresence>,
    #[serde(default)]
    pub ban_status: Option<BanStatus>,
    #[serde(default)]
    pub cosmetics: Option<LegendCosmetics>,
    #[serde(default)]
    pub account_badges: Vec<BadgeItem>,
    #[serde(default)]
    pub legend_badges: Vec<BadgeItem>,
    #[serde(default)]
    pub equipped_trackers: Vec<EquippedTracker>,
    #[serde(default)]
    pub all_legends: Vec<LegendSummaryCard>,
    #[serde(default)]
    pub career_totals: Option<CareerTotals>,
    #[serde(default)]
    pub ranked_overview: Option<RankedOverview>,
    #[serde(default)]
    pub grind_sessions: Vec<GrindSession>,
    #[serde(default)]
    pub ranked_legends: Vec<RankedLegendStat>,
    #[serde(default)]
    pub party_breakdown: Vec<PartyStat>,
    #[serde(default)]
    pub split_finishes: Vec<SplitFinish>,
    #[serde(default)]
    pub live_squad: Option<LiveSquadMatch>,
    #[serde(default)]
    pub observed_teammates: Vec<ObservedTeammate>,
    #[serde(default)]
    pub apex_ranked_slug: Option<String>,
    pub history: History,
    pub squad_status: SquadStatus,
    pub metrics: WindowMetrics,
    pub metrics_all: WindowMetrics,
    pub evidence: Vec<EvidenceItem>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SampleProfileSummary {
    pub display_name: String,
    pub profile_key: String,
    pub verified_uid: Option<String>,
    pub rank: String,
    pub current_rp: u32,
    pub recent_count: u32,
    pub recent_with_damage: u32,
    pub total_cards: u32,
    pub ranked_cards: u32,
    pub with_damage: u32,
    pub squad_status: SquadStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SampleCatalog {
    pub observed_date_beijing: String,
    pub season: u32,
    pub split: u32,
    pub platform: Platform,
    pub total_profiles: u32,
    pub total_recent_records: u32,
    pub total_recent_with_damage: u32,
    pub total_recent_with_teammates: u32,
    pub total_observed_cards: u32,
    pub total_observed_ranked_cards: u32,
    pub total_observed_with_damage: u32,
    pub profiles: Vec<SampleProfileSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RecentQueryEntry {
    pub id: String,
    pub query: String,
    pub kind: LookupKind,
    pub platform: Platform,
    pub mode: DataMode,
    pub namespace: DataNamespace,
    pub source: SourceId,
    pub profile_key: String,
    pub display_name: String,
    pub rank: Option<String>,
    pub current_rp: Option<u32>,
    #[serde(default)]
    pub avatar_url: Option<String>,
    pub last_used_utc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CachedSnapshotSummary {
    pub composite_key: String,
    pub namespace: DataNamespace,
    pub source: SourceId,
    pub platform: Platform,
    pub profile_key: String,
    pub display_name: String,
    pub rank: Option<String>,
    pub current_rp: Option<u32>,
    pub season: Option<u32>,
    pub split: Option<u32>,
    pub card_count: u32,
    pub updated_at_utc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ImportPreviewRequest {
    pub raw_text: String,
    pub platform: Platform,
    pub display_name: Option<String>,
    pub profile_key: Option<String>,
    pub rank: Option<String>,
    pub current_rp: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ImportRowWarning {
    pub line: usize,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ImportPreviewResult {
    pub cards: Vec<RankedCard>,
    pub warnings: Vec<ImportRowWarning>,
    pub ignored_lines: usize,
    pub metrics: WindowMetrics,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ImportConfirmRequest {
    pub display_name: String,
    pub profile_key: Option<String>,
    pub verified_uid: Option<String>,
    pub platform: Platform,
    pub rank: Option<String>,
    pub current_rp: Option<u32>,
    pub season: Option<u32>,
    pub split: Option<u32>,
    pub raw_text: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum RotationMode {
    BrRanked,
    BrPubs,
    Ltm,
    Wildcard,
}

impl RotationMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::BrRanked => "br_ranked",
            Self::BrPubs => "br_pubs",
            Self::Ltm => "ltm",
            Self::Wildcard => "wildcard",
        }
    }

    pub fn label(&self) -> &'static str {
        match self {
            Self::BrRanked => "BR 排位",
            Self::BrPubs => "BR 匹配",
            Self::Ltm => "混合模式",
            Self::Wildcard => "狂野模式",
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RotationStatus {
    Active,
    Expired,
    Unavailable,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MapRotationSnapshot {
    pub mode: RotationMode,
    pub status: RotationStatus,
    pub current_map: Option<String>,
    #[serde(default)]
    pub event_name: Option<String>,
    #[serde(default)]
    pub asset_url: Option<String>,
    pub next_map: Option<String>,
    #[serde(default)]
    pub next_asset_url: Option<String>,
    pub start_utc: Option<String>,
    pub end_utc: Option<String>,
    pub source: SourceId,
    pub source_label: String,
    pub source_url: String,
    pub fetched_at_utc: String,
    pub stale: bool,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PlatformPredatorCap {
    pub platform: Platform,
    pub cutoff_rp: u32,
    pub found_rank: i32,
    pub gatekeeper_uid: Option<String>,
    pub total_masters_and_preds: u32,
    pub updated_at_utc: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PredatorCapSnapshot {
    pub pc: PlatformPredatorCap,
    pub ps4: PlatformPredatorCap,
    pub x1: PlatformPredatorCap,
    pub switch: PlatformPredatorCap,
    pub fetched_at_utc: String,
    pub source_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LeaderboardEntry {
    pub rank: u32,
    pub display_name: String,
    pub profile_slug: String,
    pub platform: Platform,
    pub tier: String,
    pub rp: u32,
    pub delta_24h: Option<i32>,
    pub last_match_delta: Option<i32>,
    pub legend: Option<String>,
    pub avatar_url: Option<String>,
    pub party: Option<String>,
    pub presence: String,
    pub presence_state: String,
    #[serde(default)]
    pub live_squad_size: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LeaderboardPage {
    pub platform: Platform,
    pub page: u32,
    pub entries: Vec<LeaderboardEntry>,
    pub pred_cap_rp: Option<u32>,
    pub fetched_at_utc: String,
    pub source_label: String,
    pub source_url: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ShareWindowMode {
    Recent5,
    AllVisible,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ShareReportRequest {
    pub snapshot: Snapshot,
    pub anonymous: bool,
    pub window_mode: ShareWindowMode,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ShareReport {
    pub text: String,
    pub player_label: String,
    pub rank_label: String,
    pub window_label: String,
    pub net_rp_label: String,
    pub max_damage_label: String,
    pub avg_damage_label: String,
    pub damage_coverage_label: String,
    pub kills_label: String,
    pub origin_badge: String,
    pub disclaimer: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SaveSharePngRequest {
    pub path: String,
    pub png_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SaveSharePngResult {
    pub saved: bool,
    pub bytes_written: usize,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ClearScope {
    RecentQueries,
    LiveCache,
    ManualImports,
    All,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ClearResult {
    pub deleted_recent: usize,
    pub deleted_snapshots: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AppSettings {
    pub record_recent_queries: bool,
    pub default_anonymous_share: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            record_recent_queries: true,
            default_anonymous_share: true,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ProviderHealthState {
    Available,
    Partial,
    Unavailable,
    RateLimited,
    VerificationRequired,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ProviderHealth {
    pub source: SourceId,
    pub label: String,
    pub capability: String,
    pub state: ProviderHealthState,
    pub detail: String,
    pub cooldown_until_utc: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum OpenSourceTarget {
    AlsProfileName,
    AlsProfileUid,
    AlsMatchHistory,
    AlsSquad,
    VeryApexProfile,
    AlsCurrentMap,
    AlsRankedMap,
    TrackerHome,
    ApexRankedLobbies,
    ApexRankedPlayer,
    AlsApiPortal,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct OpenSourceRequest {
    pub target: OpenSourceTarget,
    pub platform: Platform,
    pub identifier: Option<String>,
}

impl OpenSourceRequest {
    pub fn build_allowed_url(&self) -> Result<String, AppError> {
        let plat = self.platform.as_str();
        let require_digits = |id: &Option<String>| -> Result<String, AppError> {
            let raw = id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| AppError::invalid_input("缺少有效的数字档案编号。"))?;
            if !raw.chars().all(|c| c.is_ascii_digit()) || raw.len() > 32 {
                return Err(AppError::invalid_input("数字档案编号格式不合法。"));
            }
            Ok(raw.to_string())
        };

        let require_name = |id: &Option<String>| -> Result<String, AppError> {
            let raw = id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| AppError::invalid_input("缺少有效的玩家昵称。"))?;
            if raw.chars().count() > MAX_QUERY_CHARS
                || raw.chars().any(char::is_control)
                || raw.contains('/')
                || raw.contains('\\')
                || raw.contains('?')
                || raw.contains('#')
                || raw.contains("://")
            {
                return Err(AppError::invalid_input("玩家昵称包含非法字符。"));
            }
            Ok(encode_path_segment(raw))
        };

        match self.target {
            OpenSourceTarget::AlsProfileName => {
                let encoded = require_name(&self.identifier)?;
                Ok(format!(
                    "https://apexlegendsstatus.com/profile/{plat}/{encoded}"
                ))
            }
            OpenSourceTarget::AlsProfileUid => {
                let uid = require_digits(&self.identifier)?;
                Ok(format!(
                    "https://apexlegendsstatus.com/profile/uid/{plat}/{uid}"
                ))
            }
            OpenSourceTarget::AlsMatchHistory => {
                let uid = require_digits(&self.identifier)?;
                Ok(format!(
                    "https://apexlegendsstatus.com/profile/uid/{plat}/{uid}#S-match-history"
                ))
            }
            OpenSourceTarget::AlsSquad => {
                let uid = require_digits(&self.identifier)?;
                Ok(format!(
                    "https://apexlegendsstatus.com/profile/uid/{plat}/{uid}#S-squad"
                ))
            }
            OpenSourceTarget::VeryApexProfile => {
                let uid = require_digits(&self.identifier)?;
                Ok(format!("https://www.veryapex.com/player/{plat}/{uid}"))
            }
            OpenSourceTarget::AlsCurrentMap => {
                Ok("https://apexlegendsstatus.com/current-map".to_string())
            }
            OpenSourceTarget::AlsRankedMap => {
                Ok("https://apexlegendsstatus.com/current-map/battle_royale/ranked".to_string())
            }
            OpenSourceTarget::TrackerHome => Ok("https://apex.tracker.gg/".to_string()),
            OpenSourceTarget::ApexRankedLobbies => Ok("https://apexranked.com/lobbies".to_string()),
            OpenSourceTarget::ApexRankedPlayer => {
                let raw = self
                    .identifier
                    .as_deref()
                    .filter(|s| !s.trim().trim_start_matches('/').is_empty())
                    .ok_or_else(|| AppError::invalid_input("缺少猎杀榜玩家路径。"))?;
                let slug = validate_apexranked_slug(raw)?;
                let encoded = encode_path_segment(slug);
                Ok(format!("https://apexranked.com/{encoded}"))
            }
            OpenSourceTarget::AlsApiPortal => Ok("https://portal.apexlegendsapi.com/".to_string()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_query_and_preserves_cjk_spaces_and_numeric_names() {
        let ok_space = LookupRequest {
            request_id: "r1".into(),
            query: "  Rudy Greyrat  ".into(),
            kind: LookupKind::EaName,
            platform: Platform::Pc,
            mode: DataMode::Live,
            refresh: false,
        }
        .validate_and_normalize()
        .unwrap();
        assert_eq!(ok_space.query, "Rudy Greyrat");

        let ok_cjk = LookupRequest {
            request_id: "r2".into(),
            query: "我想气死你呢".into(),
            kind: LookupKind::EaName,
            platform: Platform::Pc,
            mode: DataMode::Live,
            refresh: false,
        }
        .validate_and_normalize()
        .unwrap();
        assert_eq!(ok_cjk.query, "我想气死你呢");

        let ok_num_name = LookupRequest {
            request_id: "r3".into(),
            query: "123456".into(),
            kind: LookupKind::EaName,
            platform: Platform::Pc,
            mode: DataMode::Live,
            refresh: false,
        }
        .validate_and_normalize()
        .unwrap();
        assert_eq!(ok_num_name.query, "123456");

        for bad in [
            "",
            "   ",
            "foo/bar",
            "https://evil.example/x",
            "bad\x07name",
            &"a".repeat(65),
        ] {
            let err = LookupRequest {
                request_id: "r4".into(),
                query: bad.into(),
                kind: LookupKind::EaName,
                platform: Platform::Pc,
                mode: DataMode::Live,
                refresh: false,
            }
            .validate_and_normalize()
            .unwrap_err();
            assert_eq!(err.code, crate::error::ErrorCode::InvalidInput);
        }
    }

    #[test]
    fn encodes_spaces_and_cjk_in_allowed_urls() {
        let req = OpenSourceRequest {
            target: OpenSourceTarget::AlsProfileName,
            platform: Platform::Pc,
            identifier: Some("Rudy Greyrat".into()),
        };
        assert_eq!(
            req.build_allowed_url().unwrap(),
            "https://apexlegendsstatus.com/profile/PC/Rudy%20Greyrat"
        );

        let bad_uid = OpenSourceRequest {
            target: OpenSourceTarget::AlsProfileUid,
            platform: Platform::Pc,
            identifier: Some("12345/evil".into()),
        };
        assert!(bad_uid.build_allowed_url().is_err());
    }

    #[test]
    fn serde_json_contract_matches_typescript_boundary() {
        assert_eq!(
            serde_json::to_string(&SourceId::VeryApex).unwrap(),
            "\"veryapex\""
        );
        assert_eq!(
            serde_json::to_string(&ShareWindowMode::Recent5).unwrap(),
            "\"recent5\""
        );
        assert_eq!(serde_json::to_string(&Platform::Pc).unwrap(), "\"PC\"");
    }

    #[test]
    fn sanitizes_apexranked_slug_and_parses_all_source_ids() {
        let ok = OpenSourceRequest {
            target: OpenSourceTarget::ApexRankedPlayer,
            platform: Platform::Pc,
            identifier: Some("/PredAce~pc-1111".into()),
        };
        assert_eq!(
            ok.build_allowed_url().unwrap(),
            "https://apexranked.com/PredAce~pc-1111"
        );

        for bad in [
            "bad slug",
            "bad\tslug",
            "bad\x07slug",
            "bad\"slug",
            "bad&slug",
            "bad%20slug",
            "a/b",
            "a..b",
        ] {
            let req = OpenSourceRequest {
                target: OpenSourceTarget::ApexRankedPlayer,
                platform: Platform::Pc,
                identifier: Some(bad.into()),
            };
            assert!(req.build_allowed_url().is_err(), "expected err for {bad:?}");
        }

        for src in [
            SourceId::ApexLegendsStatus,
            SourceId::VeryApex,
            SourceId::Tracker,
            SourceId::ApexRanked,
            SourceId::SampleFixture,
            SourceId::ManualImport,
        ] {
            assert_eq!(SourceId::from_db_str(src.as_str()), Some(src));
        }
        assert_eq!(SourceId::from_db_str("unknown"), None);

        assert_eq!(
            format_rank_zh("Apex Predator", 1, 12).as_deref(),
            Some("Apex 猎杀者 #12")
        );
        assert_eq!(format_rank_zh("Diamond", 4, -1).as_deref(), Some("钻石 IV"));
    }

    #[test]
    fn enforces_media_url_csp_allowlist() {
        for ok in [
            "https://api.mozambiquehe.re/assets/ranks/apexpredator1.png",
            "https://apexlegendsstatus.com/assets/icon.png",
            "https://apexranked.com/static/av.jpg",
            "https://secure.download.dm.origin.com/production/avatar/123.jpg",
            "https://drop-assets.ea.com/images/seer.jpg",
            "https://API.MOZAMBIQUEHE.RE/assets/icons/wraith.png",
        ] {
            assert!(is_allowed_media_url(ok), "expected allowed URL: {ok}");
        }

        for bad in [
            "",
            "http://api.mozambiquehe.re/assets/ranks/master1.png",
            "https://cdn.example.com/av.png",
            "https://api.mozambiquehe.re.evil.com/x.png",
            "https://api.mozambiquehe.re:8443/x.png",
            "https://user:pass@api.mozambiquehe.re/x.png",
            "https://api.mozambiquehe.re/a\nb.png",
            "javascript:alert(1)",
            "data:image/png;base64,AAAA",
        ] {
            assert!(!is_allowed_media_url(bad), "expected rejected URL: {bad:?}");
        }
    }

    #[test]
    fn validates_bounded_ids_and_ascii_fast_eq_icase() {
        assert_eq!(
            validate_bounded_id("标识", "  abc-123  ", 16).unwrap(),
            "abc-123"
        );
        assert_eq!(
            validate_bounded_id("标识", "段位中文", 4).unwrap(),
            "段位中文"
        );

        for bad in ["", "   ", "bad\x07id", "bad\nid", "12345"] {
            let err = validate_bounded_id("标识", bad, 4).unwrap_err();
            assert_eq!(err.code, crate::error::ErrorCode::InvalidInput);
        }

        assert!(ascii_fast_eq_icase("AlphaPred", "alphapred"));
        assert!(!ascii_fast_eq_icase("AlphaPred", "BetaPred"));
        assert!(ascii_fast_eq_icase("我想气死你呢", "我想气死你呢"));
        assert!(ascii_fast_eq_icase("ÜBER_Player", "über_player"));
        assert!(!ascii_fast_eq_icase("ÜBER_Player", "other"));
    }
}
