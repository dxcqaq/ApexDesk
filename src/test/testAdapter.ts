import type { ApexDeskApi } from '../api/client';
import type {
  ApiKeyStatus,
  AppError,
  AppSettings,
  CachedSnapshotSummary,
  ClearResult,
  ClearScope,
  ImportConfirmRequest,
  ImportPreviewRequest,
  ImportPreviewResult,
  LeaderboardEntry,
  LeaderboardPage,
  LiveLobbiesSnapshot,
  LiveSquadMatch,
  LobbyMember,
  LookupRequest,
  MapRotationSnapshot,
  MetricAggregate,
  ObservedTeammate,
  OpenSourceRequest,
  Platform,
  PredatorCapSnapshot,
  ProviderHealth,
  RankedCard,
  RecentQueryEntry,
  RotationMode,
  SaveSharePngRequest,
  SaveSharePngResult,
  SearchSuggestion,
  ServerStatusSnapshot,
  ShareReport,
  ShareReportRequest,
  Snapshot,
  WindowMetrics,
} from '../api/types';

function computeAgg(cards: RankedCard[], pick: (c: RankedCard) => number | null): MetricAggregate {
  let known = 0;
  let total = 0;
  let max = 0;
  for (const c of cards) {
    const v = pick(c);
    if (v !== null) {
      if (known === 0 || v > max) max = v;
      known += 1;
      total += v;
    }
  }
  return {
    known_count: known,
    sample_count: cards.length,
    total: known === 0 ? null : total,
    average: known === 0 ? null : Math.round(total / known),
    max: known === 0 ? null : max,
  };
}

function computeMetrics(
  cards: RankedCard[],
  currentRp: number | null,
  limit?: number,
): WindowMetrics {
  const slice = limit !== undefined ? cards.slice(0, limit) : cards;
  const net = slice.reduce((acc, c) => acc + c.rp_delta, 0);
  let rp_gap_warning: string | null = null;
  if (
    slice.length > 0 &&
    currentRp !== null &&
    slice[0]?.rp_after !== null &&
    slice[0]!.rp_after !== currentRp
  ) {
    rp_gap_warning = '当前档案 RP 与最近可见记录不一致，期间可能漏记或尚未同步';
  }
  return {
    window_size: slice.length,
    total_visible_cards: cards.length,
    net_rp_delta: net,
    damage: computeAgg(slice, (c) => c.damage),
    kills: computeAgg(slice, (c) => c.kills),
    rp_gap_warning,
  };
}

function formatSigned(n: number): string {
  if (n > 0) return `+${n.toLocaleString('en-US')}`;
  if (n < 0) return `−${Math.abs(n).toLocaleString('en-US')}`;
  return '0';
}

export const DEFAULT_MOCK_SQUAD_MEMBERS: LobbyMember[] = [
  {
    name: 'DCG_ShaoChieh',
    ladder_pos: 4,
    rp: 58_231,
    legend: 'Ash',
    squad_group: 1,
    profile_slug: 'pc-dcg-shaochieh',
  },
  {
    name: 'TeammateAlpha',
    ladder_pos: 18,
    rp: 48_920,
    legend: 'Horizon',
    squad_group: 1,
    profile_slug: 'pc-teammatealpha',
  },
  {
    name: 'TeammateBeta',
    ladder_pos: 25,
    rp: 46_150,
    legend: 'Bangalore',
    squad_group: 1,
    profile_slug: 'pc-teammatebeta',
  },
];

export function buildMockLiveSnapshot(
  displayName: string,
  profileKey: string,
  opts?: {
    platform?: Platform;
    rank?: string;
    currentRp?: number;
    ladderPos?: number;
    source?: Snapshot['player']['source'];
    cards?: RankedCard[];
    liveSquad?: LiveSquadMatch | null;
    observedTeammates?: ObservedTeammate[];
    reqId?: string;
  },
): Snapshot {
  const platform = opts?.platform ?? 'PC';
  const currentRp = opts?.currentRp ?? 18_420;
  const ladderPos = opts?.ladderPos ?? 6;
  const cards: RankedCard[] = opts?.cards ?? [
    {
      source_match_id: null,
      display_order: 1,
      ended_at_utc: null,
      observed_label: 'Dec 31, 12:50 AM PST',
      duration_s: 1120,
      map: "World's Edge",
      legend: 'Horizon',
      legend_icon_url: null,
      party: 'TRIO',
      rp_delta: 285,
      rp_after: currentRp,
      damage: 1481,
      kills: 4,
      wins: 1,
      weapon_damage_notes: [],
      teammates: { status: 'unknown' },
      origin: opts?.source === 'apex_ranked' ? 'live_apex_ranked' : 'live_als',
    },
    {
      source_match_id: null,
      display_order: 2,
      ended_at_utc: null,
      observed_label: '35m ago',
      duration_s: 615,
      map: "World's Edge",
      legend: 'Bangalore',
      legend_icon_url: null,
      party: 'TRIO',
      rp_delta: -60,
      rp_after: currentRp - 285,
      damage: null,
      kills: 0,
      wins: null,
      weapon_damage_notes: [],
      teammates: { status: 'hidden' },
      origin: opts?.source === 'apex_ranked' ? 'live_apex_ranked' : 'live_als',
    },
  ];

  const squadmates = DEFAULT_MOCK_SQUAD_MEMBERS.filter(
    (m) => m.name.toLowerCase() !== displayName.toLowerCase(),
  );

  return {
    schema_version: 3,
    request_id: opts?.reqId ?? 'test-req',
    namespace: 'live',
    player: {
      source: opts?.source ?? 'apex_legends_status',
      platform,
      profile_key: profileKey,
      display_name: displayName,
      verified_uid: /^\d+$/.test(profileKey) ? profileKey : null,
    },
    season: 31,
    split: 2,
    rank: opts?.rank ?? `Apex 猎杀者 #${ladderPos}`,
    current_rp: currentRp,
    current_legend: 'Horizon',
    avatar_url: null,
    club_tag: 'DCG',
    rank_img_url: null,
    rank_top_percent: 'Top 0.05%',
    rank_global_pos: ladderPos,
    rank_global_percent: 'Top 0.05%',
    ladder_pos: ladderPos,
    legend_banner_url: null,
    legend_icon_url: null,
    account_level: 500,
    prestige_level: 3,
    level_progress_pct: 72,
    realtime: {
      is_online: true,
      is_in_game: true,
      state_text: '游戏中',
      party_full: true,
    },
    ban_status: {
      is_active: false,
      remaining_seconds: 0,
      last_ban_reason: null,
    },
    cosmetics: {
      skin: 'Dark Matter',
      skin_rarity: 'Legendary',
      frame: 'Predator S31',
      frame_rarity: 'Legendary',
      pose: 'Zero Gravity',
      pose_rarity: 'Epic',
      intro: 'Another soft landing',
    },
    account_badges: [
      { name: 'Spitfire Mastery', value: 828, category: 'Weapon Mastery' },
      { name: 'Apex Predator S31', value: 1, category: 'Ranked' },
    ],
    legend_badges: [
      { name: '20 Kills Wake', value: 20, category: 'Combat' },
      { name: '4K Damage Wrath', value: 4, category: 'Combat' },
      { name: 'Team Work 10/10/10', value: 4, category: 'Squad' },
    ],
    equipped_trackers: [
      { label: 'BR Kills', value: '18,450', top_percent: '前 0.1%', rank_pos: 420 },
      { label: 'BR Damage', value: '5,420,100', top_percent: '前 0.2%', rank_pos: 680 },
    ],
    all_legends: [
      {
        name: 'Horizon',
        icon_url: null,
        banner_url: null,
        trackers: [
          { label: 'BR 击杀', value: '18,450', top_percent: 'Top 0.1%', rank_pos: 420 },
          { label: 'BR 胜场', value: '820', top_percent: 'Top 0.2%', rank_pos: 510 },
        ],
      },
      {
        name: 'Bangalore',
        icon_url: null,
        banner_url: null,
        trackers: [
          { label: 'BR 击杀', value: '12,300', top_percent: 'Top 0.3%', rank_pos: 910 },
          { label: 'BR 伤害', value: '3,910,000', top_percent: 'Top 0.4%', rank_pos: 1120 },
        ],
      },
      {
        name: 'Ash',
        icon_url: null,
        banner_url: null,
        trackers: [{ label: 'BR 击杀', value: '6,840', top_percent: 'Top 0.8%', rank_pos: 2150 }],
      },
    ],
    career_totals: {
      kills: 42_100,
      damage: 12_850_000,
      wins: 1_920,
      games_played: 11_400,
      headshots: 14_320,
      revives: 3_410,
      executions: 620,
      shield_damage: 9_420_000,
      kd: '3.69',
    },
    ranked_overview: {
      games_7d: 48,
      net_rp_7d: 2_840,
      best_game: 465,
      worst_game: -85,
      pred_buffer_rp: Math.max(0, currentRp - 18_987),
    },
    grind_sessions: [
      {
        started_label: 'Dec 30, 3:15 PM PST',
        games: 24,
        net_rp: 5808,
        pos_neg_label: '21 / 3',
        best_gain: 599,
        worst_loss: -85,
        length_label: '9h 35m',
        status: 'Recent RP change',
      },
      {
        started_label: 'Dec 29, 8:00 PM PST',
        games: 18,
        net_rp: 940,
        pos_neg_label: '12 / 6',
        best_gain: 465,
        worst_loss: -85,
        length_label: '3h 40m',
        status: 'Ended',
      },
    ],
    ranked_legends: [
      { legend: 'Horizon', games: 24, share_label: '50%', net_rp: 1_820, avg_rp: 76 },
      { legend: 'Bangalore', games: 14, share_label: '29%', net_rp: 690, avg_rp: 49 },
      { legend: 'Ash', games: 10, share_label: '21%', net_rp: 330, avg_rp: 33 },
    ],
    party_breakdown: [
      { party: 'Trio', games: 45, share_label: '78% (45 of 58)', net_rp: 2_610, avg_rp: 58 },
      { party: 'Duo', games: 9, share_label: '16% (9 of 58)', net_rp: 280, avg_rp: 31 },
      { party: 'Solo', games: 4, share_label: '7% (4 of 58)', net_rp: -50, avg_rp: -13 },
    ],
    split_finishes: [
      {
        split_label: 'Season 31 · Split 1',
        rp: 31055,
        position_label: '#329',
        last_seen_utc: '2026-12-15 17:26:05',
      },
      {
        split_label: 'Season 30 · Split 2',
        rp: 52_340,
        position_label: '#9',
        last_seen_utc: '2026-09-20 18:00:00',
      },
    ],
    live_squad:
      opts && 'liveSquad' in opts
        ? opts.liveSquad
        : {
            lobby_key: 'lobby-tokyo-1',
            map_name: "World's Edge",
            game_mode: 'BR Ranked',
            match_sec: 785,
            squads_left: 7,
            pred_density: 5,
            difficulty_heat: 92,
            squadmates,
            other_lobby_preds: [
              {
                name: 'RivalAce',
                ladder_pos: 42,
                rp: 39_400,
                legend: 'Wraith',
                squad_group: 2,
                profile_slug: 'pc-rivalace',
              },
            ],
          },
    observed_teammates: opts?.observedTeammates ?? [
      {
        teammate_name: 'ObservedMateX',
        platform,
        times_seen: 3,
        last_seen_utc: '2026-12-31T08:45:00Z',
        last_map: "World's Edge",
        last_rp: 51_240,
        last_ladder_pos: 14,
        last_legend: 'Valkyrie',
      },
    ],
    apex_ranked_slug: opts?.source === 'apex_ranked' ? profileKey : null,
    history: {
      state: 'recorded',
      cards,
      page_totals: null,
    },
    squad_status: 'available',
    metrics: computeMetrics(cards, currentRp, 5),
    metrics_all: computeMetrics(cards, currentRp),
    evidence: [
      {
        module: 'profile',
        source: opts?.source ?? 'apex_legends_status',
        source_label: opts?.source === 'apex_ranked' ? 'ApexRanked 实时猎杀榜' : 'Apex Legends Status API',
        source_url: 'https://apexranked.com/player/test',
        fetched_at_utc: '2026-12-31T08:00:00Z',
        observed_date_beijing: null,
        cached_at_utc: null,
        acquisition: 'live_api',
        stale: false,
      },
    ],
    warnings: [],
  };
}

export const DEFAULT_MOCK_LEADERBOARD: LeaderboardEntry[] = [
  {
    rank: 1,
    display_name: 'NaughtyPred',
    profile_slug: 'pc-naughtypred',
    platform: 'PC',
    tier: 'Apex Predator',
    rp: 68_420,
    delta_24h: 1450,
    last_match_delta: 310,
    legend: 'Horizon',
    avatar_url: null,
    party: 'TRIO',
    presence: 'In match 8m',
    presence_state: 'in_match',
  },
  {
    rank: 2,
    display_name: 'ImperialApex',
    profile_slug: 'pc-imperialapex',
    platform: 'PC',
    tier: 'Apex Predator',
    rp: 64_110,
    delta_24h: -120,
    last_match_delta: -55,
    legend: 'Bangalore',
    avatar_url: null,
    party: 'TRIO',
    presence: 'In lobby',
    presence_state: 'in_lobby',
  },
  {
    rank: 3,
    display_name: 'GenburtenTest',
    profile_slug: 'pc-genburtentest',
    platform: 'PC',
    tier: 'Apex Predator',
    rp: 61_980,
    delta_24h: 890,
    last_match_delta: 240,
    legend: 'Catalyst',
    avatar_url: null,
    party: 'TRIO',
    presence: 'Offline',
    presence_state: 'offline',
  },
  {
    rank: 4,
    display_name: 'DCG_ShaoChieh',
    profile_slug: 'pc-dcg-shaochieh',
    platform: 'PC',
    tier: 'Apex Predator',
    rp: 58_231,
    delta_24h: 620,
    last_match_delta: 195,
    legend: 'Ash',
    avatar_url: null,
    party: 'TRIO',
    presence: 'In match 13m',
    presence_state: 'in_match',
    live_squad_size: 3,
  },
];

const EXTRA_MOCK_PLAYERS: Record<
  string,
  { display_name: string; rank: number; rp: number; legend: string; player_uid: string }
> = {
  'pc-teammatealpha': {
    display_name: 'TeammateAlpha',
    rank: 18,
    rp: 48_920,
    legend: 'Horizon',
    player_uid: '1009001122334',
  },
  'pc-teammatebeta': {
    display_name: 'TeammateBeta',
    rank: 25,
    rp: 46_150,
    legend: 'Bangalore',
    player_uid: '1009001122335',
  },
  'pc-rivalace': {
    display_name: 'RivalAce',
    rank: 42,
    rp: 39_400,
    legend: 'Wraith',
    player_uid: '1009001122339',
  },
  'pc-solohunter': {
    display_name: 'SoloHunter',
    rank: 110,
    rp: 29_800,
    legend: 'Pathfinder',
    player_uid: '1009001122340',
  },
};

export interface TestAdapterOptions {
  liveLookupHandler?: (req: LookupRequest) => Promise<Snapshot>;
  leaderboardPlayerHandler?: (params: {
    profile_slug: string;
    platform: Platform;
    request_id: string;
    refresh: boolean;
  }) => Promise<Snapshot>;
  searchPlayersHandler?: (query: string, platform: Platform) => Promise<SearchSuggestion[]>;
  liveLobbiesHandler?: (platform: Platform, refresh: boolean) => Promise<LiveLobbiesSnapshot>;
  serverStatusHandler?: (refresh: boolean) => Promise<ServerStatusSnapshot>;
  leaderboardHandler?: (platform: Platform, page: number, refresh: boolean) => Promise<LeaderboardPage>;
  allRotationsHandler?: (refresh: boolean) => Promise<MapRotationSnapshot[]>;
  rotationHandler?: (mode: RotationMode, refresh: boolean) => Promise<MapRotationSnapshot>;
  chooseSavePngPathHandler?: () => Promise<string | null>;
  saveApiKeyHandler?: (apiKey: string) => Promise<ApiKeyStatus>;
  buildShareReportHandler?: (req: ShareReportRequest) => Promise<ShareReport>;
  initialKeyConfigured?: boolean;
  initialRecent?: RecentQueryEntry[];
}

/**
 * Controlled in-memory test adapter mirroring v0.4.0 Rust Tauri command contracts.
 * Strictly isolated under src/test/ and never uses real user API keys.
 */
export function createTestAdapter(opts: TestAdapterOptions = {}) {
  const snapshots = new Map<string, Snapshot>();
  let recent: RecentQueryEntry[] = opts.initialRecent ? [...opts.initialRecent] : [];
  let settings: AppSettings = {
    record_recent_queries: true,
    default_anonymous_share: true,
  };
  let keyStatus: ApiKeyStatus = {
    configured: opts.initialKeyConfigured ?? true,
    masked_hint: opts.initialKeyConfigured === false ? null : '••••••••test',
    source: opts.initialKeyConfigured === false ? 'none' : 'local_appdata',
  };
  const copiedTexts: string[] = [];
  const savedPngCalls: SaveSharePngRequest[] = [];
  const openedExternal: OpenSourceRequest[] = [];
  const savedKeys: string[] = [];

  function parseImportText(raw: string): ImportPreviewResult {
    const lines = raw.split(/\r?\n/).map((l) => l.trim());
    const cards: RankedCard[] = [];
    let cur: Partial<RankedCard> = {};
    const flush = () => {
      if (typeof cur.rp_delta === 'number' && typeof cur.rp_after === 'number') {
        cards.push({
          source_match_id: null,
          display_order: cards.length + 1,
          ended_at_utc: null,
          duration_s: cur.duration_s ?? null,
          map: null,
          legend: cur.legend ?? null,
          rp_delta: cur.rp_delta,
          rp_after: cur.rp_after,
          damage: cur.damage ?? null,
          kills: cur.kills ?? null,
          wins: null,
          weapon_damage_notes: [],
          teammates: { status: 'unknown' },
          origin: 'manual_import',
        });
      }
      cur = {};
    };
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]!;
      if (!l) continue;
      if (l === 'NEW') {
        flush();
        continue;
      }
      if (/^Lasted\s+(\d+)m\s+(\d+)s$/i.test(l)) {
        const m = l.match(/^Lasted\s+(\d+)m\s+(\d+)s$/i)!;
        cur.duration_s = Number(m[1]) * 60 + Number(m[2]);
      } else if (/^BR▲(\d+)$/.test(l)) {
        cur.rp_delta = Number(l.slice(3));
      } else if (/^BR▼(\d+)$/.test(l)) {
        cur.rp_delta = -Number(l.slice(3));
      } else if (/^([\d,]+)\s*RP$/i.test(l)) {
        cur.rp_after = Number(l.replace(/[^\d]/g, ''));
      } else if (l === 'Damage') {
        const nxt = lines[i + 1]?.replace(/,/g, '') ?? '';
        if (/^\d+$/.test(nxt)) {
          cur.damage = Number(nxt);
          i++;
        }
      } else if (l === 'Kills') {
        const nxt = lines[i + 1]?.replace(/,/g, '') ?? '';
        if (/^\d+$/.test(nxt)) {
          cur.kills = Number(nxt);
          i++;
        }
      } else if (/Damage$/i.test(l)) {
        i++;
      } else if (!cur.legend && /^[A-Za-z][A-Za-z\s-]{1,20}$/.test(l)) {
        cur.legend = l;
      }
    }
    flush();
    return {
      cards,
      warnings: [],
      ignored_lines: 0,
      metrics: computeMetrics(cards, cards[0]?.rp_after ?? null, 5),
    };
  }

  const defaultRotations = (): MapRotationSnapshot[] => [
    {
      mode: 'br_ranked',
      status: 'active',
      current_map: "World's Edge",
      event_name: null,
      asset_url: null,
      next_map: 'Storm Point',
      next_asset_url: null,
      start_utc: '2026-12-31T08:00:00Z',
      end_utc: '2026-12-31T12:00:00Z',
      source: 'apex_legends_status',
      source_label: 'Apex Legends Status API',
      source_url: 'https://apexlegendsstatus.com/current-map',
      fetched_at_utc: '2026-12-31T09:50:00Z',
      stale: false,
      message: null,
    },
    {
      mode: 'br_pubs',
      status: 'active',
      current_map: 'Olympus',
      event_name: null,
      asset_url: null,
      next_map: 'Broken Moon',
      next_asset_url: null,
      start_utc: '2026-12-31T09:00:00Z',
      end_utc: '2026-12-31T10:30:00Z',
      source: 'apex_legends_status',
      source_label: 'Apex Legends Status API',
      source_url: 'https://apexlegendsstatus.com/current-map',
      fetched_at_utc: '2026-12-31T09:50:00Z',
      stale: false,
      message: null,
    },
    {
      mode: 'ltm',
      status: 'active',
      current_map: 'Kings Canyon',
      event_name: 'Control',
      asset_url: null,
      next_map: 'E-District',
      next_asset_url: null,
      start_utc: '2026-12-31T09:30:00Z',
      end_utc: '2026-12-31T10:15:00Z',
      source: 'apex_legends_status',
      source_label: 'Apex Legends Status API',
      source_url: 'https://apexlegendsstatus.com/current-map',
      fetched_at_utc: '2026-12-31T09:50:00Z',
      stale: false,
      message: null,
    },
    {
      mode: 'wildcard',
      status: 'active',
      current_map: 'Broken Moon',
      event_name: 'Wildcard',
      asset_url: null,
      next_map: 'Olympus',
      next_asset_url: null,
      start_utc: '2026-12-31T09:00:00Z',
      end_utc: '2026-12-31T11:00:00Z',
      source: 'apex_legends_status',
      source_label: 'Apex Legends Status API',
      source_url: 'https://apexlegendsstatus.com/current-map',
      fetched_at_utc: '2026-12-31T09:50:00Z',
      stale: false,
      message: null,
    },
  ];

  const defaultLiveLobbies = (platform: Platform): LiveLobbiesSnapshot => ({
    platform,
    generated_at: '2026-12-31T09:50:00Z',
    active_lobbies: 2,
    preds_in_match: 7,
    lobbies: [
      {
        key: 'lobby-tokyo-1',
        game_mode: 'BR Ranked',
        map_name: "World's Edge",
        match_sec: 785,
        pred_density: 5,
        avg_ladder_pos: 19,
        difficulty_score: 88,
        difficulty_heat: 4,
        squads_left: 7,
        confirmed_stacks: 2,
        members: [
          ...DEFAULT_MOCK_SQUAD_MEMBERS,
          {
            name: 'RivalAce',
            ladder_pos: 42,
            rp: 39_400,
            legend: 'Wraith',
            squad_group: 2,
            profile_slug: 'pc-rivalace',
          },
          {
            name: 'SoloHunter',
            ladder_pos: 110,
            rp: 29_800,
            legend: 'Pathfinder',
            squad_group: null,
            profile_slug: 'pc-solohunter',
          },
        ],
      },
      {
        key: 'lobby-frankfurt-2',
        game_mode: 'BR Ranked',
        map_name: 'Storm Point',
        match_sec: 420,
        pred_density: 2,
        avg_ladder_pos: 2,
        difficulty_score: 82,
        difficulty_heat: 3,
        squads_left: 12,
        confirmed_stacks: 1,
        members: [
          {
            name: 'NaughtyPred',
            ladder_pos: 1,
            rp: 68_420,
            legend: 'Horizon',
            squad_group: 1,
            profile_slug: 'pc-naughtypred',
          },
          {
            name: 'ImperialApex',
            ladder_pos: 2,
            rp: 64_110,
            legend: 'Bangalore',
            squad_group: 1,
            profile_slug: 'pc-imperialapex',
          },
        ],
      },
    ],
  });

  const defaultServerStatus = (): ServerStatusSnapshot => ({
    fetched_at_utc: '2026-12-31T09:50:00Z',
    groups: [
      {
        group_name: 'Origin 登录',
        regions: [
          { region: 'EU-West', status: 'UP', response_ms: 42 },
          { region: 'US-East', status: 'UP', response_ms: 58 },
          { region: 'Asia', status: 'UP', response_ms: 36 },
        ],
      },
      {
        group_name: 'Apex 跨平台联机',
        regions: [
          { region: 'EU-West', status: 'UP', response_ms: 49 },
          { region: 'US-West', status: 'SLOW', response_ms: 215 },
          { region: 'Asia', status: 'UP', response_ms: 31 },
        ],
      },
      {
        group_name: 'EA 账号系统',
        regions: [
          { region: 'EU-West', status: 'UP', response_ms: 38 },
          { region: 'Asia', status: 'UP', response_ms: 44 },
        ],
      },
    ],
  });

  const api: ApexDeskApi = {
    async lookupPlayer(req: LookupRequest): Promise<Snapshot> {
      if (opts.liveLookupHandler) {
        return opts.liveLookupHandler(req);
      }
      const snap = buildMockLiveSnapshot(req.query, req.query, {
        platform: req.platform,
        reqId: req.request_id,
      });
      if (settings.record_recent_queries) {
        const id = `live:apex_legends_status:${req.platform}:${snap.player.profile_key}`;
        recent = [
          {
            id,
            query: req.query,
            kind: req.kind,
            platform: req.platform,
            mode: 'live',
            namespace: 'live',
            source: 'apex_legends_status',
            profile_key: snap.player.profile_key,
            display_name: snap.player.display_name,
            rank: snap.rank,
            current_rp: snap.current_rp,
            avatar_url: null,
            last_used_utc: new Date().toISOString(),
          },
          ...recent.filter((r) => r.id !== id),
        ];
      }
      return snap;
    },
    async lookupLeaderboardPlayer(params): Promise<Snapshot> {
      if (opts.leaderboardPlayerHandler) {
        return opts.leaderboardPlayerHandler(params);
      }
      const lbEntry = DEFAULT_MOCK_LEADERBOARD.find((e) => e.profile_slug === params.profile_slug);
      if (lbEntry) {
        return buildMockLiveSnapshot(lbEntry.display_name, lbEntry.profile_slug, {
          platform: params.platform,
          rank: `Apex 猎杀者 #${lbEntry.rank}`,
          currentRp: lbEntry.rp,
          ladderPos: lbEntry.rank,
          source: 'apex_ranked',
          reqId: params.request_id,
        });
      }
      const extra = EXTRA_MOCK_PLAYERS[params.profile_slug];
      if (extra) {
        return buildMockLiveSnapshot(extra.display_name, params.profile_slug, {
          platform: params.platform,
          rank: `Apex 猎杀者 #${extra.rank}`,
          currentRp: extra.rp,
          ladderPos: extra.rank,
          source: 'apex_ranked',
          reqId: params.request_id,
        });
      }
      const fallback = DEFAULT_MOCK_LEADERBOARD[0]!;
      return buildMockLiveSnapshot(fallback.display_name, fallback.profile_slug, {
        platform: params.platform,
        rank: `Apex 猎杀者 #${fallback.rank}`,
        currentRp: fallback.rp,
        ladderPos: fallback.rank,
        source: 'apex_ranked',
        reqId: params.request_id,
      });
    },
    async searchPlayers(query: string, platform: Platform): Promise<SearchSuggestion[]> {
      if (opts.searchPlayersHandler) {
        return opts.searchPlayersHandler(query, platform);
      }
      const needle = query.trim().toLowerCase();
      if (!needle) return [];
      const pool: SearchSuggestion[] = [
        ...DEFAULT_MOCK_LEADERBOARD.map((e) => ({
          display_name: e.display_name,
          player_uid: null,
          platform,
          rp: e.rp,
          ladder_pos: e.rank,
          rank_name: e.tier,
          legend: e.legend,
          profile_slug: e.profile_slug,
          last_seen_at: '2026-12-31T09:45:00Z',
        })),
        ...Object.entries(EXTRA_MOCK_PLAYERS).map(([slug, p]) => ({
          display_name: p.display_name,
          player_uid: p.player_uid,
          platform,
          rp: p.rp,
          ladder_pos: p.rank,
          rank_name: 'Apex Predator',
          legend: p.legend,
          profile_slug: slug,
          last_seen_at: '2026-12-31T09:48:00Z',
        })),
      ];
      return pool.filter((s) => s.display_name.toLowerCase().includes(needle));
    },
    async getLiveLobbies(platform: Platform, refresh: boolean): Promise<LiveLobbiesSnapshot> {
      if (opts.liveLobbiesHandler) {
        return opts.liveLobbiesHandler(platform, refresh);
      }
      return defaultLiveLobbies(platform);
    },
    async getServerStatus(refresh: boolean): Promise<ServerStatusSnapshot> {
      if (opts.serverStatusHandler) {
        return opts.serverStatusHandler(refresh);
      }
      return defaultServerStatus();
    },
    async getLeaderboard(platform: Platform, page: number, refresh: boolean): Promise<LeaderboardPage> {
      if (opts.leaderboardHandler) {
        return opts.leaderboardHandler(platform, page, refresh);
      }
      const entries = DEFAULT_MOCK_LEADERBOARD.map((e) => ({ ...e, platform }));
      return {
        platform,
        page,
        entries,
        pred_cap_rp: platform === 'PC' ? 18_987 : 16_500,
        fetched_at_utc: '2026-12-31T09:50:00Z',
        source_label: 'ApexRanked 实时猎杀榜',
        source_url: `https://apexranked.com/?platform=${platform}&page=${page}`,
      };
    },
    async getPredatorCap(): Promise<PredatorCapSnapshot> {
      return {
        pc: {
          platform: 'PC',
          cutoff_rp: 18_987,
          found_rank: 750,
          gatekeeper_uid: '1013136711474',
          total_masters_and_preds: 4181,
          updated_at_utc: '2026-12-31T09:50:00Z',
        },
        ps4: {
          platform: 'PS4',
          cutoff_rp: 16_420,
          found_rank: 750,
          gatekeeper_uid: null,
          total_masters_and_preds: 3200,
          updated_at_utc: '2026-12-31T09:50:00Z',
        },
        x1: {
          platform: 'X1',
          cutoff_rp: 15_890,
          found_rank: 750,
          gatekeeper_uid: null,
          total_masters_and_preds: 2100,
          updated_at_utc: '2026-12-31T09:50:00Z',
        },
        switch: {
          platform: 'SWITCH',
          cutoff_rp: 15_000,
          found_rank: 750,
          gatekeeper_uid: null,
          total_masters_and_preds: 410,
          updated_at_utc: '2026-12-31T09:50:00Z',
        },
        fetched_at_utc: '2026-12-31T09:50:00Z',
        source_label: 'ALS 官方 /predator',
      };
    },
    async getAllRotations(refresh: boolean): Promise<MapRotationSnapshot[]> {
      if (opts.allRotationsHandler) {
        return opts.allRotationsHandler(refresh);
      }
      if (opts.rotationHandler) {
        return Promise.all([
          opts.rotationHandler('br_ranked', refresh),
          opts.rotationHandler('br_pubs', refresh),
          opts.rotationHandler('ltm', refresh),
          opts.rotationHandler('wildcard', refresh),
        ]);
      }
      return defaultRotations();
    },
    async getRotation(mode, refresh) {
      if (opts.rotationHandler) {
        return opts.rotationHandler(mode, refresh);
      }
      return (
        defaultRotations().find((r) => r.mode === mode) ?? {
          mode,
          status: 'unavailable',
          current_map: null,
          next_map: null,
          start_utc: null,
          end_utc: null,
          source: 'apex_legends_status',
          source_label: 'Apex Legends Status API',
          source_url: 'https://apexlegendsstatus.com/current-map',
          fetched_at_utc: '2026-12-31T09:50:00Z',
          stale: false,
          message: '无数据',
        }
      );
    },
    async getApiKeyStatus(): Promise<ApiKeyStatus> {
      return { ...keyStatus };
    },
    async saveApiKey(apiKey: string): Promise<ApiKeyStatus> {
      if (opts.saveApiKeyHandler) {
        return opts.saveApiKeyHandler(apiKey);
      }
      const trimmed = apiKey.trim();
      if (trimmed.length < 8) {
        throw {
          code: 'invalid_input',
          message: 'API Key 长度无效。',
          retry_after_s: null,
          candidates: [],
          cached_fallback: null,
        } satisfies AppError;
      }
      savedKeys.push(trimmed);
      keyStatus = {
        configured: true,
        masked_hint: `••••••••${trimmed.slice(-4)}`,
        source: 'local_appdata',
      };
      return { ...keyStatus };
    },
    async clearApiKey(): Promise<ApiKeyStatus> {
      keyStatus = {
        configured: false,
        masked_hint: null,
        source: 'none',
      };
      return { ...keyStatus };
    },
    async listRecent() {
      return [...recent];
    },
    async removeRecent(id) {
      recent = recent.filter((r) => r.id !== id);
      return [...recent];
    },
    async loadCached({ namespace, source, platform, profile_key }) {
      const k = `${namespace}:${source}:${platform}:${profile_key}`;
      return snapshots.get(k) ?? null;
    },
    async listCachedSnapshots(): Promise<CachedSnapshotSummary[]> {
      return [...snapshots.entries()].map(([composite_key, s]) => ({
        composite_key,
        namespace: s.namespace,
        source: s.player.source,
        platform: s.player.platform,
        profile_key: s.player.profile_key,
        display_name: s.player.display_name,
        rank: s.rank,
        current_rp: s.current_rp,
        season: s.season,
        split: s.split,
        card_count: s.history.state === 'recorded' ? s.history.cards.length : 0,
        updated_at_utc: new Date().toISOString(),
      }));
    },
    async previewImport(request: ImportPreviewRequest) {
      return parseImportText(request.raw_text);
    },
    async confirmImport(request: ImportConfirmRequest): Promise<Snapshot> {
      const prev = parseImportText(request.raw_text);
      const profileKey = request.profile_key || `manual:${request.display_name.toLowerCase()}`;
      const snap: Snapshot = {
        schema_version: 3,
        request_id: 'import-ok',
        namespace: 'manual_import',
        player: {
          source: 'manual_import',
          platform: request.platform,
          profile_key: profileKey,
          display_name: request.display_name,
          verified_uid: request.verified_uid,
        },
        season: request.season,
        split: request.split,
        rank: request.rank,
        current_rp: request.current_rp ?? prev.cards[0]?.rp_after ?? null,
        current_legend: prev.cards[0]?.legend ?? null,
        history: { state: 'recorded', cards: prev.cards, page_totals: null },
        squad_status: 'unknown',
        metrics: computeMetrics(prev.cards, request.current_rp, 5),
        metrics_all: computeMetrics(prev.cards, request.current_rp),
        evidence: [
          {
            module: 'history',
            source: 'manual_import',
            source_label: '用户手动粘贴导入',
            source_url: null,
            fetched_at_utc: new Date().toISOString(),
            observed_date_beijing: null,
            cached_at_utc: null,
            acquisition: 'manual_import',
            stale: false,
          },
        ],
        warnings: ['本快照由用户手动粘贴导入。'],
      };
      const key = `manual_import:manual_import:${request.platform}:${profileKey}`;
      snapshots.set(key, snap);
      if (settings.record_recent_queries) {
        recent = [
          {
            id: key,
            query: request.display_name,
            kind: 'ea_name',
            platform: request.platform,
            mode: 'live',
            namespace: 'manual_import',
            source: 'manual_import',
            profile_key: profileKey,
            display_name: request.display_name,
            rank: snap.rank,
            current_rp: snap.current_rp,
            avatar_url: null,
            last_used_utc: new Date().toISOString(),
          },
          ...recent.filter((r) => r.id !== key),
        ];
      }
      return snap;
    },
    async clearLocalData(scope: ClearScope): Promise<ClearResult> {
      let deleted_recent = 0;
      let deleted_snapshots = 0;
      if (scope === 'recent_queries' || scope === 'all') {
        deleted_recent = recent.length;
        recent = [];
      }
      if (scope === 'all' || scope === 'live_cache' || scope === 'manual_imports') {
        for (const [k, s] of [...snapshots.entries()]) {
          if (
            scope === 'all' ||
            (scope === 'live_cache' && s.namespace === 'live') ||
            (scope === 'manual_imports' && s.namespace === 'manual_import')
          ) {
            snapshots.delete(k);
            deleted_snapshots += 1;
          }
        }
      }
      return { deleted_recent, deleted_snapshots };
    },
    async getSettings() {
      return { ...settings };
    },
    async updateSettings(next) {
      settings = { ...next };
      return { ...settings };
    },
    async getProviderHealth(): Promise<ProviderHealth[]> {
      return [
        {
          source: 'apex_legends_status',
          label: 'Apex Legends Status 官方 API',
          capability: 'EA ID / UID 战绩 + 全英雄统计 + 地图轮换 + 猎杀门槛 + 服务器状态',
          state: keyStatus.configured ? 'available' : 'verification_required',
          detail: keyStatus.configured ? '本机 API Key 已配置' : '未配置本机 API Key',
          cooldown_until_utc: null,
        },
        {
          source: 'apex_ranked',
          label: 'ApexRanked 实时猎杀榜',
          capability: 'Top 750 猎杀排行榜、实时车队大厅与排位对局记录',
          state: 'available',
          detail: '公开 SSR 直连可用',
          cooldown_until_utc: null,
        },
      ];
    },
    async getStorageStatus() {
      return { degraded_in_memory: false, message: null };
    },
    async buildShareReport(req: ShareReportRequest): Promise<ShareReport> {
      if (opts.buildShareReportHandler) {
        return opts.buildShareReportHandler(req);
      }
      const m = req.window_mode === 'recent5' ? req.snapshot.metrics : req.snapshot.metrics_all;
      const player_label = req.anonymous ? '匿名玩家' : req.snapshot.player.display_name;
      const rank_label = req.snapshot.rank ?? '段位未记录';
      const window_label =
        req.window_mode === 'recent5'
          ? `最近 ${m.window_size} 条排位`
          : `全部可见 ${m.window_size} 条排位`;
      const net_rp_label = `${formatSigned(m.net_rp_delta)} RP`;
      const max_damage_label =
        m.damage.max !== null ? m.damage.max.toLocaleString('en-US') : '未记录';
      const avg_damage_label =
        m.damage.average !== null ? m.damage.average.toLocaleString('en-US') : '未记录';
      const damage_coverage_label = `${m.damage.known_count}/${m.damage.sample_count}`;
      const origin_badge =
        req.snapshot.namespace === 'manual_import' ? '用户手动导入' : '公开来源记录';
      return {
        text: `${player_label} · ${rank_label} ｜${window_label} ${net_rp_label} ｜最高伤害 ${max_damage_label} ｜伤害覆盖 ${damage_coverage_label} ｜${origin_badge}`,
        player_label,
        rank_label,
        window_label,
        net_rp_label,
        max_damage_label,
        avg_damage_label,
        damage_coverage_label,
        kills_label: m.kills.total !== null ? String(m.kills.total) : '未记录',
        origin_badge,
        disclaimer: '仅统计已记录排位，未含账号编号、队友与查询时间',
      };
    },
    async chooseSavePngPath() {
      if (opts.chooseSavePngPathHandler) return opts.chooseSavePngPathHandler();
      return null;
    },
    async saveSharePng(req: SaveSharePngRequest): Promise<SaveSharePngResult> {
      savedPngCalls.push(req);
      return { saved: true, bytes_written: 128 };
    },
    async openSource(req: OpenSourceRequest) {
      openedExternal.push(req);
    },
    async copyToClipboard(text: string) {
      copiedTexts.push(text);
    },
  };

  return {
    api,
    copiedTexts,
    savedPngCalls,
    openedExternal,
    savedKeys,
    getSnapshotCount: () => snapshots.size,
  };
}
