export type Platform = 'PC' | 'PS4' | 'X1' | 'SWITCH';
export type LookupKind = 'ea_name' | 'als_profile_key' | 'verified_uid';
export type DataMode = 'live' | 'sample';
export type DataNamespace = 'sample' | 'live' | 'manual_import';

export type SourceId =
  | 'apex_legends_status'
  | 'veryapex'
  | 'tracker'
  | 'apex_ranked'
  | 'sample_fixture'
  | 'manual_import';

export type ErrorCode =
  | 'invalid_input'
  | 'not_found'
  | 'ambiguous'
  | 'offline'
  | 'timeout'
  | 'rate_limited'
  | 'verification_required'
  | 'source_changed'
  | 'storage_error'
  | 'invalid_import';

export interface ApiKeyStatus {
  configured: boolean;
  masked_hint: string | null;
  source: string;
}

export interface PlayerCandidate {
  source: SourceId;
  source_label: string;
  platform: Platform;
  profile_key: string;
  display_name: string;
  verified_uid: string | null;
  rank: string | null;
  current_rp: number | null;
  updated_at: string | null;
  note: string;
}

export interface AppError {
  code: ErrorCode;
  message: string;
  retry_after_s: number | null;
  candidates: PlayerCandidate[];
  cached_fallback: Snapshot | null;
}

export interface LookupRequest {
  request_id: string;
  query: string;
  kind: LookupKind;
  platform: Platform;
  mode: DataMode;
  refresh: boolean;
}

export interface PlayerRef {
  source: SourceId;
  platform: Platform;
  profile_key: string;
  display_name: string;
  verified_uid: string | null;
}

export interface TeammateRef {
  display_name: string;
  verified_uid: string | null;
  evidence_origin: string;
}

export type Teammates =
  | { status: 'unknown' }
  | { status: 'hidden' }
  | { status: 'named'; members: TeammateRef[] };

export type CardOrigin = 'sample_fixture' | 'live_als' | 'live_apex_ranked' | 'manual_import';

export interface WeaponDamageNote {
  label: string;
  value: number;
}

export interface RankedCard {
  source_match_id: string | null;
  display_order: number;
  ended_at_utc: string | null;
  observed_label?: string | null;
  duration_s: number | null;
  map: string | null;
  legend: string | null;
  legend_icon_url?: string | null;
  party?: string | null;
  rp_delta: number;
  rp_after: number | null;
  damage: number | null;
  kills: number | null;
  wins: number | null;
  weapon_damage_notes: WeaponDamageNote[];
  teammates: Teammates;
  origin: CardOrigin;
}

export interface PageObservationTotals {
  total_cards: number;
  ranked_cards: number;
  with_damage: number;
}

export type HistoryUnavailableReason =
  | 'lazy_loaded'
  | 'html_shell'
  | 'verification_required'
  | 'rate_limited'
  | 'timeout'
  | 'offline'
  | 'source_changed'
  | 'login_required'
  | 'unsupported';

export type History =
  | {
      state: 'recorded';
      cards: RankedCard[];
      page_totals: PageObservationTotals | null;
    }
  | {
      state: 'empty_split';
      reason: string;
    }
  | {
      state: 'unavailable';
      reason_code: HistoryUnavailableReason;
      message: string;
    };

export type SquadStatus = 'hidden' | 'no_records' | 'unavailable' | 'available' | 'unknown';

export interface MetricAggregate {
  known_count: number;
  sample_count: number;
  total: number | null;
  average: number | null;
  max: number | null;
}

export interface WindowMetrics {
  window_size: number;
  total_visible_cards: number;
  net_rp_delta: number;
  damage: MetricAggregate;
  kills: MetricAggregate;
  rp_gap_warning: string | null;
}

export interface EvidenceItem {
  module: string;
  source: SourceId;
  source_label: string;
  source_url: string | null;
  fetched_at_utc: string | null;
  observed_date_beijing: string | null;
  cached_at_utc: string | null;
  acquisition: string;
  stale: boolean;
}

export interface EquippedTracker {
  label: string;
  value: string;
  top_percent?: string | null;
  rank_pos?: number | null;
}

export interface RealtimePresence {
  is_online: boolean;
  is_in_game: boolean;
  state_text: string;
  party_full: boolean;
}

export interface LegendCosmetics {
  skin: string | null;
  skin_rarity?: string | null;
  frame: string | null;
  frame_rarity?: string | null;
  pose: string | null;
  pose_rarity?: string | null;
  intro: string | null;
}

export interface BadgeItem {
  name: string;
  value: number;
  category?: string | null;
}

export interface BanStatus {
  is_active: boolean;
  remaining_seconds: number;
  last_ban_reason: string | null;
}

export interface LegendSummaryCard {
  name: string;
  icon_url: string | null;
  banner_url: string | null;
  trackers: EquippedTracker[];
}

export interface CareerTotals {
  kills: number | null;
  damage: number | null;
  wins: number | null;
  games_played: number | null;
  headshots?: number | null;
  revives?: number | null;
  executions?: number | null;
  shield_damage?: number | null;
  kd: string | null;
}

export interface RankedOverview {
  games_7d: number | null;
  net_rp_7d: number | null;
  best_game: number | null;
  worst_game: number | null;
  pred_buffer_rp: number | null;
}

export interface GrindSession {
  started_label: string;
  games: number;
  net_rp: number;
  pos_neg_label: string;
  best_gain: number;
  worst_loss: number;
  length_label: string;
  status: string;
}

export interface RankedLegendStat {
  legend: string;
  games: number;
  share_label: string;
  net_rp: number;
  avg_rp: number;
}

export interface PartyStat {
  party: string;
  games: number;
  share_label: string;
  net_rp: number;
  avg_rp: number;
}

export interface SplitFinish {
  split_label: string;
  rp: number;
  position_label: string;
  last_seen_utc: string;
}

export interface LobbyMember {
  name: string;
  ladder_pos: number | null;
  rp: number;
  legend: string | null;
  squad_group: number | null;
  profile_slug: string | null;
}

export interface LiveSquadMatch {
  lobby_key: string;
  map_name: string;
  game_mode: string;
  match_sec: number;
  squads_left: number | null;
  pred_density: number;
  difficulty_heat: number;
  squadmates: LobbyMember[];
  other_lobby_preds: LobbyMember[];
}

export interface LiveLobby {
  key: string;
  game_mode: string;
  map_name: string;
  match_sec: number;
  pred_density: number;
  avg_ladder_pos: number | null;
  difficulty_score: number;
  difficulty_heat: number;
  squads_left: number | null;
  confirmed_stacks: number;
  members: LobbyMember[];
}

export interface LiveLobbiesSnapshot {
  platform: Platform;
  generated_at: string;
  active_lobbies: number;
  preds_in_match: number;
  lobbies: LiveLobby[];
}

export interface SearchSuggestion {
  display_name: string;
  player_uid: string | null;
  platform: Platform;
  rp: number | null;
  ladder_pos: number | null;
  rank_name: string | null;
  legend: string | null;
  profile_slug: string | null;
  last_seen_at: string | null;
}

export interface ServerRegionStatus {
  region: string;
  status: string;
  response_ms: number;
}

export interface ServerGroupStatus {
  group_name: string;
  regions: ServerRegionStatus[];
}

export interface ServerStatusSnapshot {
  groups: ServerGroupStatus[];
  fetched_at_utc: string;
}

export interface ObservedTeammate {
  teammate_name: string;
  platform: Platform;
  times_seen: number;
  last_seen_utc: string;
  last_map: string | null;
  last_rp: number | null;
  last_ladder_pos: number | null;
  last_legend: string | null;
}

export interface Snapshot {
  schema_version: number;
  request_id: string;
  namespace: DataNamespace;
  player: PlayerRef;
  season: number | null;
  split: number | null;
  rank: string | null;
  current_rp: number | null;
  current_legend: string | null;
  avatar_url?: string | null;
  club_tag?: string | null;
  rank_img_url?: string | null;
  rank_top_percent?: string | null;
  rank_global_pos?: number | null;
  rank_global_percent?: string | null;
  ladder_pos?: number | null;
  legend_banner_url?: string | null;
  legend_icon_url?: string | null;
  account_level?: number | null;
  prestige_level?: number | null;
  level_progress_pct?: number | null;
  realtime?: RealtimePresence | null;
  ban_status?: BanStatus | null;
  cosmetics?: LegendCosmetics | null;
  account_badges?: BadgeItem[];
  legend_badges?: BadgeItem[];
  equipped_trackers?: EquippedTracker[];
  all_legends?: LegendSummaryCard[];
  career_totals?: CareerTotals | null;
  ranked_overview?: RankedOverview | null;
  grind_sessions?: GrindSession[];
  ranked_legends?: RankedLegendStat[];
  party_breakdown?: PartyStat[];
  split_finishes?: SplitFinish[];
  live_squad?: LiveSquadMatch | null;
  observed_teammates?: ObservedTeammate[];
  apex_ranked_slug?: string | null;
  history: History;
  squad_status: SquadStatus;
  metrics: WindowMetrics;
  metrics_all: WindowMetrics;
  evidence: EvidenceItem[];
  warnings: string[];
}

export interface RecentQueryEntry {
  id: string;
  query: string;
  kind: LookupKind;
  platform: Platform;
  mode: DataMode;
  namespace: DataNamespace;
  source: SourceId;
  profile_key: string;
  display_name: string;
  rank: string | null;
  current_rp: number | null;
  avatar_url?: string | null;
  last_used_utc: string;
}

export interface CachedSnapshotSummary {
  composite_key: string;
  namespace: DataNamespace;
  source: SourceId;
  platform: Platform;
  profile_key: string;
  display_name: string;
  rank: string | null;
  current_rp: number | null;
  season: number | null;
  split: number | null;
  card_count: number;
  updated_at_utc: string;
}

export interface ImportPreviewRequest {
  raw_text: string;
  platform: Platform;
  display_name: string | null;
  profile_key: string | null;
  rank: string | null;
  current_rp: number | null;
}

export interface ImportRowWarning {
  line: number;
  message: string;
}

export interface ImportPreviewResult {
  cards: RankedCard[];
  warnings: ImportRowWarning[];
  ignored_lines: number;
  metrics: WindowMetrics;
}

export interface ImportConfirmRequest {
  display_name: string;
  profile_key: string | null;
  verified_uid: string | null;
  platform: Platform;
  rank: string | null;
  current_rp: number | null;
  season: number | null;
  split: number | null;
  raw_text: string;
}

export type RotationMode = 'br_ranked' | 'br_pubs' | 'ltm' | 'wildcard';
export type RotationStatus = 'active' | 'expired' | 'unavailable';

export interface MapRotationSnapshot {
  mode: RotationMode;
  status: RotationStatus;
  current_map: string | null;
  event_name?: string | null;
  asset_url?: string | null;
  next_map: string | null;
  next_asset_url?: string | null;
  start_utc: string | null;
  end_utc: string | null;
  source: SourceId;
  source_label: string;
  source_url: string;
  fetched_at_utc: string;
  stale: boolean;
  message: string | null;
}

export interface PlatformPredatorCap {
  platform: Platform;
  cutoff_rp: number;
  found_rank: number;
  gatekeeper_uid: string | null;
  total_masters_and_preds: number;
  updated_at_utc: string | null;
}

export interface PredatorCapSnapshot {
  pc: PlatformPredatorCap;
  ps4: PlatformPredatorCap;
  x1: PlatformPredatorCap;
  switch: PlatformPredatorCap;
  fetched_at_utc: string;
  source_label: string;
}

export interface LeaderboardEntry {
  rank: number;
  display_name: string;
  profile_slug: string;
  platform: Platform;
  tier: string;
  rp: number;
  delta_24h: number | null;
  last_match_delta: number | null;
  legend: string | null;
  avatar_url: string | null;
  party: string | null;
  presence: string;
  presence_state: string;
  live_squad_size?: number | null;
}

export interface LeaderboardPage {
  platform: Platform;
  page: number;
  entries: LeaderboardEntry[];
  pred_cap_rp: number | null;
  fetched_at_utc: string;
  source_label: string;
  source_url: string;
}

export type ShareWindowMode = 'recent5' | 'all_visible';

export interface ShareReportRequest {
  snapshot: Snapshot;
  anonymous: boolean;
  window_mode: ShareWindowMode;
}

export interface ShareReport {
  text: string;
  player_label: string;
  rank_label: string;
  window_label: string;
  net_rp_label: string;
  max_damage_label: string;
  avg_damage_label: string;
  damage_coverage_label: string;
  kills_label: string;
  origin_badge: string;
  disclaimer: string;
}

export interface SaveSharePngRequest {
  path: string;
  png_base64: string;
}

export interface SaveSharePngResult {
  saved: boolean;
  bytes_written: number;
}

export type ClearScope = 'recent_queries' | 'live_cache' | 'manual_imports' | 'all';

export interface ClearResult {
  deleted_recent: number;
  deleted_snapshots: number;
}

export interface AppSettings {
  record_recent_queries: boolean;
  default_anonymous_share: boolean;
}

export type ProviderHealthState =
  | 'available'
  | 'partial'
  | 'unavailable'
  | 'rate_limited'
  | 'verification_required';

export interface ProviderHealth {
  source: SourceId;
  label: string;
  capability: string;
  state: ProviderHealthState;
  detail: string;
  cooldown_until_utc: string | null;
}

export interface StorageStatus {
  degraded_in_memory: boolean;
  message: string | null;
}

export type OpenSourceTarget =
  | 'als_profile_name'
  | 'als_profile_uid'
  | 'als_match_history'
  | 'als_squad'
  | 'very_apex_profile'
  | 'als_current_map'
  | 'als_ranked_map'
  | 'tracker_home'
  | 'apex_ranked_lobbies'
  | 'apex_ranked_player'
  | 'als_api_portal';

export interface OpenSourceRequest {
  target: OpenSourceTarget;
  platform: Platform;
  identifier: string | null;
}
