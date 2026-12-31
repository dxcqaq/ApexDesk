import {
  formatDurationMmSs,
  formatSignedRp,
  translateRarity,
} from '../../api/legends';
import type {
  CareerTotals,
  LegendCosmetics,
  PartyStat,
  RankedCard,
  RankedOverview,
} from '../../api/types';

export type ProfileSubTab = 'overview' | 'analytics' | 'legends';
export type PartyKind = 'trio' | 'duo' | 'solo';

export interface RarityDisplay {
  label: string;
  color: string;
}

export interface NormalizedPartyItem {
  stat: PartyStat;
  kind: PartyKind;
  pctLabel: string;
  pctNum: number;
  widthPct: number;
}

export interface CosmeticDisplayItem {
  slot: string;
  name: string;
  rarity?: string | null;
}

const PARENS_RE = /\s*\([^)]*\)/g;
const PCT_RE = /\d+(?:\.\d+)?%/;
const SESSION_POS_NEG_RE = /(\d+)\s*[A-Za-z+\-]*\s*\/\s*[A-Za-z+\-]*\s*(\d+)/;
export const NUMERIC_PROFILE_KEY_RE = /^\d+$/;

const BADGE_CATEGORY_ZH: Record<string, string> = {
  ranked: '排位',
  account: '账号',
  combat: '战斗',
  squad: '小队',
  legend: '英雄',
  event: '活动',
  season: '赛季',
  arenas: '竞技场',
  general: '通用',
};

/**
 * Strip parenthetical counts such as " (45 of 58)" or "(102 of 216)" from share labels,
 * returning only a clean percentage string like "78%".
 */
export function cleanSharePct(raw: string | null | undefined): string {
  if (!raw || !raw.trim()) return '0%';
  const withoutParens = raw.replace(PARENS_RE, '').trim();
  const cleanMatch = withoutParens.match(PCT_RE);
  if (cleanMatch) return cleanMatch[0];
  const anyMatch = raw.match(PCT_RE);
  if (anyMatch) return anyMatch[0];
  return withoutParens || '0%';
}

export function parseSharePctValue(raw: string | null | undefined): number {
  const clean = cleanSharePct(raw);
  const num = Number.parseFloat(clean.replace('%', ''));
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(100, num);
}

export function resolvePartyKind(party: string): PartyKind {
  const low = party.trim().toLowerCase();
  if (low.includes('trio') || low.includes('三排')) return 'trio';
  if (low.includes('duo') || low.includes('双排')) return 'duo';
  return 'solo';
}

export function formatBanRemaining(seconds: number): string {
  if (seconds <= 0) return '即将解除';
  if (seconds >= 86400) {
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    return hours > 0 ? `${days} 天 ${hours} 小时` : `${days} 天`;
  }
  return formatDurationMmSs(seconds);
}

export function resolveRarityDisplay(rarity: string | null | undefined): RarityDisplay {
  const trimmed = (rarity ?? '').trim();
  const label = trimmed ? translateRarity(trimmed) : '已装备';
  const key = `${trimmed} ${label}`.toLowerCase();
  if (
    key.includes('mythic') ||
    key.includes('heirloom') ||
    key.includes('神话') ||
    key.includes('传家宝')
  ) {
    return { label, color: '#fb7185' };
  }
  if (key.includes('legendary') || key.includes('传说') || key.includes('金')) {
    return { label, color: '#eab308' };
  }
  if (key.includes('epic') || key.includes('史诗') || key.includes('紫')) {
    return { label, color: '#c084fc' };
  }
  if (key.includes('rare') || key.includes('稀有') || key.includes('蓝')) {
    return { label, color: '#38bdf8' };
  }
  if (key.includes('common') || key.includes('普通') || key.includes('白')) {
    return { label, color: '#94a3b8' };
  }
  return { label, color: 'var(--text-muted)' };
}

export function parseSessionPosNeg(
  label: string,
): { pos: number; neg: number; gainPct: number } | null {
  const match = label.match(SESSION_POS_NEG_RE);
  if (!match) return null;
  const pos = Number(match[1]);
  const neg = Number(match[2]);
  if (!Number.isFinite(pos) || !Number.isFinite(neg)) return null;
  const total = pos + neg;
  const gainPct = total > 0 ? Math.round((pos / total) * 100) : 0;
  return { pos, neg, gainPct };
}

export function isSessionActiveStatus(rawStatus: string, translatedStatus: string): boolean {
  const low = rawStatus.trim().toLowerCase();
  return (
    low.includes('live') ||
    low.includes('active') ||
    low.includes('recent') ||
    low.includes('ongoing') ||
    translatedStatus.includes('进行中') ||
    translatedStatus.includes('近期活跃')
  );
}

export function translateBadgeCategory(category: string): string {
  const trimmed = category.trim();
  if (!trimmed) return '';
  return BADGE_CATEGORY_ZH[trimmed.toLowerCase()] ?? trimmed;
}

export function formatHeatValue(heat: number): string {
  return Number.isInteger(heat) ? String(heat) : heat.toFixed(1);
}

export function formatSignedAvgRp(avg: number): string {
  const rounded = Math.round(avg * 10) / 10;
  return formatSignedRp(rounded);
}

export function teammatesCellLabel(card: RankedCard): string {
  switch (card.teammates.status) {
    case 'named':
      return card.teammates.members.map((m) => m.display_name).join('、') || '—';
    case 'hidden':
      return '未公开';
    case 'unknown':
      return '—';
  }
}

export function buildNormalizedParty(partyBreakdown: PartyStat[]): NormalizedPartyItem[] {
  const raw = partyBreakdown.map((stat) => {
    const pctLabel = cleanSharePct(stat.share_label);
    const pctNum = parseSharePctValue(stat.share_label);
    return {
      stat,
      kind: resolvePartyKind(stat.party),
      pctLabel,
      pctNum,
    };
  });
  const totalPct = raw.reduce((acc, x) => acc + x.pctNum, 0);
  const totalGames = raw.reduce((acc, x) => acc + Math.max(0, x.stat.games), 0);
  return raw.map((item) => {
    const widthPct =
      totalPct > 0
        ? (item.pctNum / totalPct) * 100
        : totalGames > 0
          ? (Math.max(0, item.stat.games) / totalGames) * 100
          : 0;
    return { ...item, widthPct };
  });
}

export function buildCosmeticItems(
  cosmetics: LegendCosmetics | null | undefined,
): CosmeticDisplayItem[] {
  if (!cosmetics) return [];
  const list: CosmeticDisplayItem[] = [];
  if (cosmetics.skin) {
    list.push({ slot: '角色皮肤', name: cosmetics.skin, rarity: cosmetics.skin_rarity });
  }
  if (cosmetics.frame) {
    list.push({ slot: '旗帜边框', name: cosmetics.frame, rarity: cosmetics.frame_rarity });
  }
  if (cosmetics.pose) {
    list.push({ slot: '旗帜姿势', name: cosmetics.pose, rarity: cosmetics.pose_rarity });
  }
  if (cosmetics.intro) {
    list.push({ slot: '开场白语音', name: cosmetics.intro, rarity: null });
  }
  return list;
}

export function hasCareerTotalsData(career: CareerTotals | null | undefined): boolean {
  return Boolean(
    career &&
      (career.kills !== null ||
        career.damage !== null ||
        career.wins !== null ||
        career.games_played !== null ||
        career.headshots != null ||
        career.revives != null ||
        career.executions != null ||
        career.shield_damage != null ||
        career.kd !== null),
  );
}

export function hasRankedOverviewData(rankedOverview: RankedOverview | null | undefined): boolean {
  return Boolean(
    rankedOverview &&
      (rankedOverview.games_7d !== null ||
        rankedOverview.net_rp_7d !== null ||
        rankedOverview.best_game !== null ||
        rankedOverview.worst_game !== null ||
        rankedOverview.pred_buffer_rp !== null),
  );
}
