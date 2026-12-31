const EN_US_NUMBER_FMT = new Intl.NumberFormat('en-US');

const ZH_DATETIME_SEC_FMT = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const ZH_DATETIME_YMD_HM_FMT = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const ZH_DATETIME_MD_HM_FMT = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const MIDNIGHT_24_RE = / 24:/;
const MULTI_SPACE_RE = /\s+/g;
const UNDERSCORE_RE = /_/g;

const LEGEND_ZH_MAP: Record<string, string> = {
  alter: '变幻',
  ash: '艾许',
  ballistic: '弹道',
  bangalore: '班加罗尔',
  bloodhound: '寻血猎犬',
  catalyst: '卡特莉丝',
  caustic: '侵蚀',
  conduit: '导线管',
  crypto: '密客',
  fuse: '暴雷',
  gibraltar: '直布罗陀',
  horizon: '地平线',
  lifeline: '命脉',
  loba: '罗芭',
  'mad maggie': '疯玛吉',
  mirage: '幻象',
  newcastle: '纽卡斯尔',
  octane: '动力小子',
  pathfinder: '探路者',
  rampart: '兰伯特',
  revenant: '亡灵',
  seer: '希尔',
  sparrow: '麻雀',
  valkyrie: '瓦尔基里',
  vantage: '万蒂奇',
  wattson: '沃特森',
  wraith: '恶灵',
};

const MAP_ZH_MAP: Record<string, string> = {
  "world's edge": '世界尽头',
  'storm point': '风暴点',
  olympus: '奥林匹斯',
  'kings canyon': '诸王峡谷',
  'broken moon': '残月',
  'e-district': '电子区',
  thunderdome: '雷霆堡',
  'habitat 4': '4号栖息地',
  'phase runner': '相位穿梭器',
  'the core': '核心区',
  'zeus station': '宙斯站',
  'skull town': '骷髅镇',
  overflow: '熔岩溢流',
  'party crasher': '派对破坏者',
  "wattson's pylon": '沃特森能量塔',
  siphon: '熔岩虹吸',
  estates: '庄园',
  'production yard': '生产区',
};

export function formatLegendName(raw: string | null): string {
  if (!raw || !raw.trim()) return '未记录';
  const key = raw.trim().toLowerCase();
  return LEGEND_ZH_MAP[key] ?? raw.trim();
}

export function formatMapName(raw: string | null): string {
  if (!raw || !raw.trim()) return '未记录';
  const key = raw.trim().toLowerCase();
  const zh = MAP_ZH_MAP[key];
  return zh ? `${zh}（${raw.trim()}）` : raw.trim();
}

export function formatDurationMmSs(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '未记录';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatThousands(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '未记录';
  return EN_US_NUMBER_FMT.format(val);
}

export function formatSignedRp(delta: number): string {
  if (!Number.isFinite(delta)) return '0';
  if (delta > 0) return `+${EN_US_NUMBER_FMT.format(delta)}`;
  if (delta < 0) return `−${EN_US_NUMBER_FMT.format(Math.abs(delta))}`;
  return '0';
}

export function formatLocalDateTime(isoUtc: string | null): string {
  if (!isoUtc) return '未记录';
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return isoUtc;
  return ZH_DATETIME_SEC_FMT.format(d).replace(MIDNIGHT_24_RE, ' 00:');
}

export function formatLocalTimeShort(isoUtc: string | null): string {
  if (!isoUtc) return '未记录';
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return isoUtc;
  return ZH_DATETIME_MD_HM_FMT.format(d).replace(MIDNIGHT_24_RE, ' 00:');
}

const MONTH_INDEX_MAP: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

const TZ_OFFSET_HOURS: Record<string, number> = {
  pst: -8,
  pt: -8,
  pdt: -7,
  mst: -7,
  mt: -7,
  mdt: -6,
  cst: -6,
  ct: -6,
  cdt: -5,
  est: -5,
  et: -5,
  edt: -4,
  utc: 0,
  gmt: 0,
};

function formatZhLocalDate(d: Date, includeYear: boolean): string {
  const formatted = (includeYear ? ZH_DATETIME_YMD_HM_FMT : ZH_DATETIME_MD_HM_FMT).format(d);
  // Guard against older ICU runtimes emitting 24:xx for midnight with hour12: false
  return formatted.replace(MIDNIGHT_24_RE, ' 00:');
}

const ISO_DATETIME_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i;
const SQL_UTC_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;
const US_ENGLISH_TZ_RE =
  /^(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:,?\s+(\d{4}))?(?:,|\s+at)?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)\s+(PST|PDT|PT|MST|MDT|MT|CST|CDT|CT|EST|EDT|ET|UTC|GMT)$/i;
const REL_JUST_NOW_RE = /^just\s+now$/i;
const REL_LT_1M_RE = /^<\s*1\s*m(?:in(?:ute)?)?\s+ago$/i;
const REL_AGO_RE =
  /^(\d+)\s*(s(?:ec(?:ond)?s?)?|m(?:in(?:ute)?s?)?|h(?:(?:ou)?rs?)?|d(?:ays?)?)\s+ago$/i;

export function formatObservedTimeLocal(
  raw: string | null | undefined,
  nowMs = Date.now(),
  options?: { fullDate?: boolean },
): string {
  if (!raw || !raw.trim()) return '未记录';
  const trimmed = raw.trim();
  const fullDate = options?.fullDate === true;

  // Pattern D: Relative English times
  if (REL_JUST_NOW_RE.test(trimmed)) return '刚刚';
  if (REL_LT_1M_RE.test(trimmed)) return '不足1分钟前';
  const relMatch = trimmed.match(REL_AGO_RE);
  if (relMatch) {
    const amount = relMatch[1];
    const unitRaw = relMatch[2]?.toLowerCase() ?? '';
    if (amount) {
      if (unitRaw.startsWith('s')) return `${amount} 秒前`;
      if (unitRaw.startsWith('m')) return `${amount} 分钟前`;
      if (unitRaw.startsWith('h')) return `${amount} 小时前`;
      if (unitRaw.startsWith('d')) return `${amount} 天前`;
    }
  }

  // Pattern A: ISO 8601
  if (ISO_DATETIME_RE.test(trimmed)) {
    const d = new Date(trimmed);
    if (!Number.isNaN(d.getTime())) {
      const nowYear = new Date(nowMs).getFullYear();
      const includeYear = fullDate || d.getFullYear() !== nowYear;
      return formatZhLocalDate(d, includeYear);
    }
  }

  // Pattern B: UTC SQL datetime (YYYY-MM-DD HH:mm:ss)
  const sqlMatch = trimmed.match(SQL_UTC_DATETIME_RE);
  if (sqlMatch) {
    const year = Number(sqlMatch[1]);
    const month = Number(sqlMatch[2]);
    const day = Number(sqlMatch[3]);
    const hour = Number(sqlMatch[4]);
    const minute = Number(sqlMatch[5]);
    const second = sqlMatch[6] ? Number(sqlMatch[6]) : 0;
    if (
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= 31 &&
      hour <= 23 &&
      minute <= 59 &&
      second <= 59
    ) {
      const d = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
      if (
        !Number.isNaN(d.getTime()) &&
        d.getUTCFullYear() === year &&
        d.getUTCMonth() === month - 1 &&
        d.getUTCDate() === day
      ) {
        return formatZhLocalDate(d, true);
      }
    }
  }

  // Pattern C: US English date with TZ abbreviation (e.g. "Dec 31, 12:50 AM PST")
  const usMatch = trimmed.match(US_ENGLISH_TZ_RE);
  if (usMatch) {
    const monthIdx = MONTH_INDEX_MAP[(usMatch[1] ?? '').toLowerCase()];
    const day = Number(usMatch[2]);
    const explicitYear = usMatch[3] ? Number(usMatch[3]) : null;
    const rawHour = Number(usMatch[4]);
    const minute = Number(usMatch[5]);
    const second = usMatch[6] ? Number(usMatch[6]) : 0;
    const meridiem = (usMatch[7] ?? '').toUpperCase();
    const offsetHours = TZ_OFFSET_HOURS[(usMatch[8] ?? '').toLowerCase()];

    if (
      monthIdx !== undefined &&
      offsetHours !== undefined &&
      day >= 1 &&
      day <= 31 &&
      rawHour >= 1 &&
      rawHour <= 12 &&
      minute <= 59 &&
      second <= 59
    ) {
      let hour24 = rawHour;
      if (meridiem === 'AM') {
        if (rawHour === 12) hour24 = 0;
      } else if (rawHour !== 12) {
        hour24 = rawHour + 12;
      }

      const nowYear = new Date(nowMs).getUTCFullYear();
      const candidateYears =
        explicitYear !== null ? [explicitYear] : [nowYear - 1, nowYear, nowYear + 1];

      let bestMs: number | null = null;
      let bestDiff = Number.POSITIVE_INFINITY;

      for (const candidateYear of candidateYears) {
        const probe: Date = new Date(
          Date.UTC(candidateYear, monthIdx, day, hour24, minute, second),
        );
        if (
          probe.getUTCFullYear() !== candidateYear ||
          probe.getUTCMonth() !== monthIdx ||
          probe.getUTCDate() !== day
        ) {
          continue;
        }
        const utcMs = probe.getTime() - offsetHours * 3_600_000;
        const diff = Math.abs(utcMs - nowMs);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestMs = utcMs;
        }
      }

      if (bestMs !== null) {
        return formatZhLocalDate(new Date(bestMs), fullDate);
      }
    }
  }

  return trimmed;
}

const DURATION_TOKENS_RE =
  /^(?:(\d+)\s*(?:d|days?)\s*)?(?:(\d+)\s*(?:h|hrs?|hours?)\s*)?(?:(\d+)\s*(?:m|mins?|minutes?)\s*)?(?:(\d+)\s*(?:s|secs?|seconds?))?$/i;
const DUR_LT_1M_RE = /^<\s*1\s*m(?:in(?:ute)?)?$/i;
const DUR_LT_1S_RE = /^<\s*1\s*s(?:ec(?:ond)?)?$/i;

export function formatDurationTextZh(raw: string | null | undefined): string {
  if (!raw || !raw.trim()) return '未记录';
  const trimmed = raw.trim();

  if (DUR_LT_1M_RE.test(trimmed)) return '不足1分钟';
  if (DUR_LT_1S_RE.test(trimmed)) return '不足1秒';

  const m = trimmed.match(DURATION_TOKENS_RE);
  if (!m || (!m[1] && !m[2] && !m[3] && !m[4])) {
    return trimmed;
  }

  const days = m[1] !== undefined ? Number(m[1]) : null;
  const hours = m[2] !== undefined ? Number(m[2]) : null;
  const minutes = m[3] !== undefined ? Number(m[3]) : null;
  const seconds = m[4] !== undefined ? Number(m[4]) : null;

  const nonZeroUnits: Array<{ key: 'd' | 'h' | 'm' | 's'; value: number }> = [];
  if (days !== null && days > 0) nonZeroUnits.push({ key: 'd', value: days });
  if (hours !== null && hours > 0) nonZeroUnits.push({ key: 'h', value: hours });
  if (minutes !== null && minutes > 0) nonZeroUnits.push({ key: 'm', value: minutes });
  if (seconds !== null && seconds > 0) nonZeroUnits.push({ key: 's', value: seconds });

  if (nonZeroUnits.length === 0) {
    if (seconds !== null) return '0秒';
    if (minutes !== null) return '0分钟';
    if (hours !== null) return '0小时';
    return '0天';
  }

  if (nonZeroUnits.length === 1 && nonZeroUnits[0]?.key === 'm') {
    return `${nonZeroUnits[0].value}分钟`;
  }

  return nonZeroUnits
    .map((u) => {
      switch (u.key) {
        case 'd':
          return `${u.value}天`;
        case 'h':
          return `${u.value}小时`;
        case 'm':
          return `${u.value}分`;
        case 's':
          return `${u.value}秒`;
      }
    })
    .join('');
}

const TRACKER_ZH_MAP: Record<string, string> = {
  // Battle Royale core
  'br kills': 'BR 击杀',
  'br damage': 'BR 伤害',
  'br wins': 'BR 胜场',
  'br headshots': 'BR 爆头',
  'br games played': 'BR 场次',
  'br wins with full squad': 'BR 满编胜场',
  'br top 3': 'BR 前三名',
  'br winning kills': 'BR 制胜击杀',
  'br kills as kill leader': 'BR 击杀王击杀',
  'br revives': 'BR 救援',
  'br executions': 'BR 终结',
  'br finishers': 'BR 终结',
  'br shield damage': 'BR 护盾伤害',

  // Career / general
  kills: '生涯击杀',
  'career kills': '生涯击杀',
  damage: '生涯伤害',
  'career damage': '生涯伤害',
  wins: '生涯胜场',
  'career wins': '生涯胜场',
  'games played': '总场次',
  'career games played': '总场次',
  headshots: '爆头次数',
  'career headshots': '爆头次数',
  revives: '救援队友',
  'career revives': '救援队友',
  executions: '终结击杀',
  finishers: '终结击杀',
  'career executions': '终结击杀',
  'career finishers': '终结击杀',
  'shield damage': '护盾伤害',
  'career shield damage': '护盾伤害',
  'top 3': '前三名次数',
  'times placed top 3': '前三名次数',
  'career top 3': '前三名次数',
  'winning kills': '制胜击杀',
  'kills as kill leader': '击杀王期间击杀',
  'care package kills': '空投武器击杀',
  'care package weapon kills': '空投武器击杀',

  // Arenas
  'arenas kills': '竞技场击杀',
  'arenas wins': '竞技场胜场',
  'arenas damage': '竞技场伤害',
  'arenas games played': '竞技场场次',
  'arenas revives': '竞技场救援',

  // Special events
  'special event kills': '活动模式击杀',
  'special event damage': '活动模式伤害',
  'special event wins': '活动模式胜场',

  // Weapon class kills
  'smg kills': '冲锋枪击杀',
  'pistol kills': '手枪击杀',
  'shotgun kills': '霰弹枪击杀',
  'sniper kills': '狙击枪击杀',
  'ar kills': '突击步枪击杀',
  'assault rifle kills': '突击步枪击杀',
  'lmg kills': '轻机枪击杀',
  'marksman kills': '射手步枪击杀',

  // Legend ability trackers
  'grapple: travel distance': '抓钩移动距离',
  'grapple travel distance': '抓钩移动距离',
  'doc drone: healing': '治疗无人机回复量',
  'd.o.c. drone: healing': '治疗无人机回复量',
  'doc drone healing': '治疗无人机回复量',
  'enemies scanned': '扫描敌人数',
  'eye of the allfather: enemies scanned': '扫描敌人数',
  bamboozles: '诱饵欺骗次数',
  'encore: bamboozles': '诱饵欺骗次数',
  'phase time': '虚空相位时长',
  'into the void: phase time': '虚空相位时长',
  'black market': '黑市拾取',
  'black market: loot taken': '黑市拾取',
  'damage blocked': '护盾格挡伤害',
  'gun shield: damage blocked': '护盾格挡伤害',
  'traps destroyed': '摧毁陷阱数',
  silence: '沉默命中',
  'silence: enemies silenced': '沉默命中',
};

const SEASON_TRACKER_RE =
  /^(?:BR\s+)?Season\s+(\d+)\s+(?:BR\s+)?(Kills|Wins|Damage|Top\s+3|Games\s+Played|Headshots|Revives)$/i;

const TRACKER_SUFFIX_FALLBACKS: Array<[RegExp, string]> = [
  [/\s+games\s+played$/i, ' 场次'],
  [/\s+executions$/i, ' 终结'],
  [/\s+finishers$/i, ' 终结'],
  [/\s+headshots$/i, ' 爆头'],
  [/\s+revives$/i, ' 救援'],
  [/\s+damage$/i, ' 伤害'],
  [/\s+kills$/i, ' 击杀'],
  [/\s+wins$/i, ' 胜场'],
];

export function translateTrackerLabel(raw: string | null | undefined): string {
  if (!raw || !raw.trim()) return '未记录';
  const normalized = raw.trim().replace(MULTI_SPACE_RE, ' ');
  const key = normalized.toLowerCase();

  const exact = TRACKER_ZH_MAP[key];
  if (exact) return exact;

  // Handle snake_case keys if passed from raw API fields (e.g. br_kills)
  if (key.includes('_')) {
    const spaced = key.replace(UNDERSCORE_RE, ' ').replace(MULTI_SPACE_RE, ' ').trim();
    const fromSpaced = TRACKER_ZH_MAP[spaced];
    if (fromSpaced) return fromSpaced;
  }

  const seasonMatch = normalized.match(SEASON_TRACKER_RE);
  if (seasonMatch && seasonMatch[1] && seasonMatch[2]) {
    const seasonNum = seasonMatch[1];
    const metric = seasonMatch[2].toLowerCase().replace(MULTI_SPACE_RE, ' ');
    switch (metric) {
      case 'kills':
        return `S${seasonNum} 击杀`;
      case 'wins':
        return `S${seasonNum} 胜场`;
      case 'damage':
        return `S${seasonNum} 伤害`;
      case 'top 3':
        return `S${seasonNum} 前三名`;
      case 'games played':
        return `S${seasonNum} 场次`;
      case 'headshots':
        return `S${seasonNum} 爆头`;
      case 'revives':
        return `S${seasonNum} 救援`;
    }
  }

  for (const [pattern, replacement] of TRACKER_SUFFIX_FALLBACKS) {
    if (pattern.test(normalized)) {
      return normalized.replace(pattern, replacement).trim();
    }
  }

  return normalized;
}

const WEAPON_ZH_MAP: Record<string, string> = {
  spitfire: '喷火轻机枪',
  'm600 spitfire': '喷火轻机枪',
  flatline: '平行步枪',
  'vk-47 flatline': '平行步枪',
  sentinel: '哨兵狙击枪',
  'r-301': 'R-301 步枪',
  'r-301 carbine': 'R-301 步枪',
  'r-99': 'R-99 冲锋枪',
  'r-99 smg': 'R-99 冲锋枪',
  wingman: '小帮手',
  peacekeeper: '和平捍卫者',
  volt: '电能冲锋枪',
  'volt smg': '电能冲锋枪',
  nemesis: '复仇女神',
  'nemesis burst ar': '复仇女神',
  havoc: '哈沃克',
  'havoc rifle': '哈沃克',
  car: 'CAR 冲锋枪',
  'c.a.r.': 'CAR 冲锋枪',
  'c.a.r. smg': 'CAR 冲锋枪',
  'car smg': 'CAR 冲锋枪',
  mastiff: '獒犬霰弹枪',
  'mastiff shotgun': '獒犬霰弹枪',
  'eva-8': 'EVA-8',
  'eva-8 auto': 'EVA-8',
  kraber: '克莱伯',
  'kraber .50-cal sniper': '克莱伯',
  longbow: '长弓',
  'longbow dmr': '长弓',
  'charge rifle': '充能步枪',
  alternator: '转换者',
  'alternator smg': '转换者',
  prowler: '猎兽',
  'prowler burst pdw': '猎兽',
  hemlok: '赫姆洛克',
  'hemlok burst ar': '赫姆洛克',
  rampage: '暴走',
  'rampage lmg': '暴走',
  devotion: '专注轻机枪',
  'devotion lmg': '专注轻机枪',
  'l-star': 'L-STAR',
  'l-star emg': 'L-STAR',
  'g7 scout': 'G7 侦察枪',
  g7: 'G7 侦察枪',
  '30-30': '30-30 连发枪',
  '30-30 repeater': '30-30 连发枪',
  'triple take': '三重击',
  bocek: '波塞克复合弓',
  'bocek compound bow': '波塞克复合弓',
  mozambique: '莫桑比克',
  'mozambique shotgun': '莫桑比克',
  p2020: 'P2020',
  're-45': 'RE-45',
  're-45 auto': 'RE-45',
  weapon: '武器',
};

const BADGE_EXACT_ZH_MAP: Record<string, string> = {
  'account level': '账号等级徽章',
  'elite streak': '精英连胜',
  'apex predator': 'Apex 猎杀者',
  'long shot': '远距离狙杀',
  'flawless victory': '无瑕胜利',
  'triple triple': '三杀三队',
  'double duty': '双料冠军',
  'team work': '团队协作',
  teamwork: '团队协作',
  assassin: '刺客',
  'apex legend': 'Apex 传奇',
  "legend's wake": '20 杀骷髅海',
  'legend’s wake': '20 杀骷髅海',
  wake: '20 杀骷髅海',
  "legend's wrath": '高伤双锤',
  'legend’s wrath': '高伤双锤',
  wrath: '高伤双锤',
};

const BADGE_RANKED_SEASON_RE =
  /^You['’]re\s+Tiering\s+Me\s+Apart:\s*Ranked\s+Season\s+(\d+)$/i;
const BADGE_MASTERY_RE = /^(.+)\s+Mastery$/i;
const BADGE_WAKE_RE = /^.+['’]s\s+wake$/i;
const BADGE_20K_WAKE_RE = /^20\s*kills?\s+wake$/i;
const BADGE_WRATH_RE = /^.+['’]s\s+wrath$/i;
const BADGE_DMG_WRATH_RE = /^\d+k\s*(?:damage\s+)?wrath$/i;
const BADGE_PRED_SEASON_RE = /^Apex\s+Predator\s+(S\d+)$/i;
const BADGE_ACCT_LEVEL_RE = /^Account\s+Level\s+(\d+)$/i;
const BADGE_TEAMWORK_RE = /^Team\s*Work\s+(.+)$/i;
const BADGE_FLAWLESS_RE = /^Flawless\s+Victory\s+(.+)$/i;

export function translateBadgeName(raw: string | null | undefined): string {
  if (!raw || !raw.trim()) return '未记录';
  const normalized = raw.trim().replace(MULTI_SPACE_RE, ' ');
  const key = normalized.toLowerCase();

  const exact = BADGE_EXACT_ZH_MAP[key];
  if (exact) return exact;

  const rankedSeasonMatch = normalized.match(BADGE_RANKED_SEASON_RE);
  if (rankedSeasonMatch?.[1]) {
    return `S${rankedSeasonMatch[1]} 排位段位徽章`;
  }

  const masteryMatch = normalized.match(BADGE_MASTERY_RE);
  if (masteryMatch?.[1]) {
    const weaponRaw = masteryMatch[1].trim();
    const weaponZh = WEAPON_ZH_MAP[weaponRaw.toLowerCase()] ?? weaponRaw;
    return `${weaponZh}精通`;
  }

  if (BADGE_WAKE_RE.test(normalized) || BADGE_20K_WAKE_RE.test(normalized)) {
    return '20 杀骷髅海';
  }
  if (BADGE_WRATH_RE.test(normalized) || BADGE_DMG_WRATH_RE.test(normalized)) {
    return '高伤双锤';
  }

  const predSeasonMatch = normalized.match(BADGE_PRED_SEASON_RE);
  if (predSeasonMatch?.[1]) {
    return `Apex 猎杀者 ${predSeasonMatch[1].toUpperCase()}`;
  }

  const acctLevelMatch = normalized.match(BADGE_ACCT_LEVEL_RE);
  if (acctLevelMatch?.[1]) {
    return `账号等级徽章 ${acctLevelMatch[1]}`;
  }

  const teamWorkMatch = normalized.match(BADGE_TEAMWORK_RE);
  if (teamWorkMatch?.[1]) {
    return `团队协作 ${teamWorkMatch[1]}`;
  }

  const flawlessMatch = normalized.match(BADGE_FLAWLESS_RE);
  if (flawlessMatch?.[1]) {
    return `无瑕胜利 ${flawlessMatch[1]}`;
  }

  return normalized;
}

const RARITY_ZH_MAP: Record<string, string> = {
  mythic: '神话',
  heirloom: '神话',
  legendary: '传说',
  epic: '史诗',
  rare: '稀有',
  common: '普通',
};

export function translateRarity(raw: string | null | undefined): string {
  if (!raw || !raw.trim()) return '未记录';
  const trimmed = raw.trim();
  return RARITY_ZH_MAP[trimmed.toLowerCase()] ?? trimmed;
}

const PARTY_ZH_MAP: Record<string, string> = {
  trio: '三排',
  trios: '三排',
  duo: '双排',
  duos: '双排',
  solo: '单排',
  solos: '单排',
};

export function translateParty(raw: string | null | undefined): string {
  if (!raw || !raw.trim()) return '未记录';
  const trimmed = raw.trim();
  return PARTY_ZH_MAP[trimmed.toLowerCase()] ?? trimmed;
}

const SESSION_STATUS_ZH_MAP: Record<string, string> = {
  'recent rp change': '近期活跃',
  active: '进行中',
  live: '进行中',
  'in progress': '进行中',
  in_progress: '进行中',
  'in-progress': '进行中',
  ended: '已结束',
  completed: '已结束',
};

const SPLIT_SEASON_RE =
  /^(?:Season\s*|S)(\d+)(?:\s*[·•\-/|]\s*|\s+)Split\s*(\d+)$/i;
const SEASON_ONLY_RE = /^Season\s*(\d+)$/i;

export function translateSessionStatus(raw: string | null | undefined): string {
  if (!raw || !raw.trim()) return '未记录';
  const normalized = raw.trim().replace(MULTI_SPACE_RE, ' ');
  return SESSION_STATUS_ZH_MAP[normalized.toLowerCase()] ?? normalized;
}

export function translateSplitLabel(raw: string | null | undefined): string {
  if (!raw || !raw.trim()) return '未记录';
  const normalized = raw.trim().replace(MULTI_SPACE_RE, ' ');

  const splitMatch = normalized.match(SPLIT_SEASON_RE);
  if (splitMatch?.[1] && splitMatch[2]) {
    return `S${splitMatch[1]} 第 ${splitMatch[2]} 赛段`;
  }

  const seasonOnlyMatch = normalized.match(SEASON_ONLY_RE);
  if (seasonOnlyMatch?.[1]) {
    return `S${seasonOnlyMatch[1]} 赛季`;
  }

  return normalized;
}

const GAME_MODE_ZH_MAP: Record<string, string> = {
  'ranked leagues': '排位赛',
  'br ranked': '排位赛',
  'battle royale ranked': '排位赛',
  ranked: '排位赛',
  'battle royale': '大逃杀匹配',
  'battle royale pubs': '大逃杀匹配',
  pubs: '大逃杀匹配',
  mixtape: '混合模式',
  ltm: '混合模式',
  control: '控制模式',
  'gun run': '子弹横飞',
  'team deathmatch': '团队死斗',
  tdm: '团队死斗',
  arenas: '竞技场',
  wildcard: '百变模式',
};

const PRESENCE_RANKED_PAREN_RE = /^in\s+(?:a\s+)?ranked\s+match\s*\(([^)]+)\)$/i;
const PRESENCE_RANKED_RE = /^in\s+(?:a\s+)?ranked\s+match(?:\s+(.+))?$/i;
const PRESENCE_MATCH_PAREN_RE = /^in\s+(?:a\s+)?match\s*\(([^)]+)\)$/i;
const PRESENCE_MATCH_RE = /^in\s+(?:a\s+)?match(?:\s+(.+))?$/i;
const PRESENCE_LOBBY_PAREN_RE = /^in\s+(?:the\s+)?lobby\s*\(([^)]+)\)$/i;
const PRESENCE_LOBBY_RE = /^in\s+(?:the\s+)?lobby(?:\s+(.+))?$/i;
const PRESENCE_COMPOSITE_RE = /^(游戏中|排位游戏中|在线|大厅中|离线)\s*[·•]\s*(.+)$/;

export function translateGameMode(raw: string | null | undefined): string {
  if (!raw || !raw.trim()) return '未记录';
  const normalized = raw.trim().replace(MULTI_SPACE_RE, ' ');
  return GAME_MODE_ZH_MAP[normalized.toLowerCase()] ?? normalized;
}

function translatePresenceFragment(fragment: string): string | null {
  const s = fragment.trim().replace(MULTI_SPACE_RE, ' ');
  const lower = s.toLowerCase();

  if (lower === 'offline') return '离线';
  if (lower === 'online') return '在线';
  if (lower === 'no recent activity') return '离线 / 无近期活动';
  if (lower === 'away') return '离开';

  const rankedParen = s.match(PRESENCE_RANKED_PAREN_RE);
  if (rankedParen?.[1]) {
    return `排位游戏中 (${rankedParen[1].trim()})`;
  }

  const rankedMatch = s.match(PRESENCE_RANKED_RE);
  if (rankedMatch) {
    if (rankedMatch[1]) {
      return `排位游戏中 · ${formatDurationTextZh(rankedMatch[1])}`;
    }
    return '排位游戏中';
  }

  const matchParen = s.match(PRESENCE_MATCH_PAREN_RE);
  if (matchParen?.[1]) {
    return `游戏中 (${matchParen[1].trim()})`;
  }

  const inMatch = s.match(PRESENCE_MATCH_RE);
  if (inMatch) {
    if (inMatch[1]) {
      return `游戏中 · ${formatDurationTextZh(inMatch[1])}`;
    }
    return '游戏中';
  }

  const lobbyParen = s.match(PRESENCE_LOBBY_PAREN_RE);
  if (lobbyParen?.[1]) {
    return `大厅中 (${lobbyParen[1].trim()})`;
  }

  const inLobby = s.match(PRESENCE_LOBBY_RE);
  if (inLobby) {
    if (inLobby[1]) {
      return `大厅中 · ${formatDurationTextZh(inLobby[1])}`;
    }
    return '大厅中';
  }

  return null;
}

export function translatePresenceText(raw: string | null | undefined): string {
  if (!raw || !raw.trim()) return '未记录';
  const normalized = raw.trim().replace(MULTI_SPACE_RE, ' ');

  const direct = translatePresenceFragment(normalized);
  if (direct !== null) return direct;

  // Handle composite strings like "游戏中 · In a match (10:20)" without duplicating status prefix
  const composite = normalized.match(PRESENCE_COMPOSITE_RE);
  if (composite?.[1] && composite[2]) {
    const translatedRest = translatePresenceFragment(composite[2]);
    if (translatedRest !== null) {
      return translatedRest;
    }
  }

  return normalized;
}

const BAN_REASON_ZH_MAP: Record<string, string> = {
  competitive_dodge_cooldown: '历史排位退赛冷却',
  none: '无封禁记录',
  competitive_abandon_penalty: '排位中途退出惩罚',
  abandon_penalty: '排位中途退出惩罚',
  account_banned: '账号已封禁',
  banned: '账号已封禁',
  cheating: '作弊封禁',
};

export function translateBanReason(raw: string | null | undefined): string {
  if (!raw || !raw.trim()) return '无封禁记录';
  const trimmed = raw.trim();
  return BAN_REASON_ZH_MAP[trimmed.toLowerCase()] ?? trimmed;
}

const TIER_DIVISION_RE = /\b(IV|III|II|I|[1-4])\b/i;

export function formatTierZh(raw: string | null | undefined): string {
  if (!raw || !raw.trim()) return '未记录';
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  if (lower.includes('predator')) return 'Apex 猎杀者';
  if (lower.includes('master')) return '大师';

  const divMatch = trimmed.match(TIER_DIVISION_RE);
  const divSuffix = divMatch?.[1] ? ` ${divMatch[1].toUpperCase()}` : '';

  if (lower.includes('diamond')) return `钻石${divSuffix}`;
  if (lower.includes('platinum')) return `白金${divSuffix}`;
  if (lower.includes('gold')) return `黄金${divSuffix}`;
  if (lower.includes('silver')) return `白银${divSuffix}`;
  if (lower.includes('bronze')) return `青铜${divSuffix}`;
  if (lower.includes('rookie')) return `菜鸟${divSuffix}`;
  if (lower.includes('unranked')) return '未定级';
  return trimmed;
}

const EVIDENCE_MODULE_ZH_MAP: Record<string, string> = {
  profile: '玩家档案',
  history: '排位历史',
  squad: '车队信息',
  rotation: '地图轮换',
};

export function translateEvidenceModule(raw: string): string {
  const key = raw.trim().toLowerCase();
  return EVIDENCE_MODULE_ZH_MAP[key] ?? raw;
}

const SOURCE_ID_ZH_MAP: Record<string, string> = {
  apex_legends_status: 'ALS 官方 API',
  apex_ranked: 'ApexRanked 实时榜单',
  manual_import: '用户手动导入',
  veryapex: 'VeryApex',
  tracker: 'Apex Tracker',
};

export function translateSourceId(raw: string): string {
  const key = raw.trim().toLowerCase();
  return SOURCE_ID_ZH_MAP[key] ?? raw;
}
