import { useEffect, useMemo, useState } from 'react';

import {
  formatDurationMmSs,
  formatDurationTextZh,
  formatLegendName,
  formatLocalDateTime,
  formatMapName,
  formatObservedTimeLocal,
  formatSignedRp,
  formatThousands,
  translateBadgeName,
  translateBanReason,
  translateGameMode,
  translateParty,
  translatePresenceText,
  translateRarity,
  translateSessionStatus,
  translateSplitLabel,
  translateTrackerLabel,
} from '../../api/legends';
import type {
  LobbyMember,
  ObservedTeammate,
  OpenSourceTarget,
  PartyStat,
  Platform,
  RankedCard,
  ShareWindowMode,
  Snapshot,
} from '../../api/types';
import { LegendAvatar, resolveLegendMeta } from '../../components/LegendAvatar';
import { RankEmblem, resolveRankTheme } from '../../components/RankEmblem';
import { RpTimeline } from '../../components/RpTimeline';
import { SafeImage } from '../../components/SafeImage';

export interface ProfileViewProps {
  snapshot: Snapshot;
  windowMode: ShareWindowMode;
  onWindowModeChange: (mode: ShareWindowMode) => void;
  onSelectCard: (card: RankedCard) => void;
  onSelectTeammate: (name: string, platform: Platform, profileSlug?: string | null) => void;
  onRefresh: () => void;
  onBackToDashboard: () => void;
  onTryAlsNameLookup?: (displayName: string) => void;
  onOpenImport: () => void;
  onOpenShare: () => void;
  onOpenExternal: (target: OpenSourceTarget, identifier: string | null) => void;
  onCopyText: (text: string, label: string) => void;
  isLoading: boolean;
}

type ProfileSubTab = 'overview' | 'analytics' | 'legends';
type PartyKind = 'trio' | 'duo' | 'solo';

/**
 * Strip parenthetical counts such as " (45 of 58)" or "(102 of 216)" from share labels,
 * returning only a clean percentage string like "78%".
 */
function cleanSharePct(raw: string | null | undefined): string {
  if (!raw || !raw.trim()) return '0%';
  const withoutParens = raw.replace(/\s*\([^)]*\)/g, '').trim();
  const cleanMatch = withoutParens.match(/\d+(?:\.\d+)?%/);
  if (cleanMatch) return cleanMatch[0];
  const anyMatch = raw.match(/\d+(?:\.\d+)?%/);
  if (anyMatch) return anyMatch[0];
  return withoutParens || '0%';
}

function parseSharePctValue(raw: string | null | undefined): number {
  const clean = cleanSharePct(raw);
  const num = Number.parseFloat(clean.replace('%', ''));
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(100, num);
}

function resolvePartyKind(party: string): PartyKind {
  const low = party.trim().toLowerCase();
  if (low.includes('trio') || low.includes('三排')) return 'trio';
  if (low.includes('duo') || low.includes('双排')) return 'duo';
  return 'solo';
}

function formatBanRemaining(seconds: number): string {
  if (seconds <= 0) return '即将解除';
  if (seconds >= 86400) {
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    return hours > 0 ? `${days} 天 ${hours} 小时` : `${days} 天`;
  }
  return formatDurationMmSs(seconds);
}

interface RarityDisplay {
  label: string;
  color: string;
}

function resolveRarityDisplay(rarity: string | null | undefined): RarityDisplay {
  const trimmed = (rarity ?? '').trim();
  const label = trimmed ? translateRarity(trimmed) : '已装备';
  const key = `${trimmed} ${label}`.toLowerCase();
  if (key.includes('mythic') || key.includes('heirloom') || key.includes('神话') || key.includes('传家宝')) {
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

function parseSessionPosNeg(label: string): { pos: number; neg: number; gainPct: number } | null {
  const match = label.match(/(\d+)\s*[A-Za-z+\-]*\s*\/\s*[A-Za-z+\-]*\s*(\d+)/);
  if (!match) return null;
  const pos = Number(match[1]);
  const neg = Number(match[2]);
  if (!Number.isFinite(pos) || !Number.isFinite(neg)) return null;
  const total = pos + neg;
  const gainPct = total > 0 ? Math.round((pos / total) * 100) : 0;
  return { pos, neg, gainPct };
}

function isSessionActiveStatus(rawStatus: string, translatedStatus: string): boolean {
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

function translateBadgeCategory(category: string): string {
  const trimmed = category.trim();
  if (!trimmed) return '';
  return BADGE_CATEGORY_ZH[trimmed.toLowerCase()] ?? trimmed;
}

function formatHeatValue(heat: number): string {
  return Number.isInteger(heat) ? String(heat) : heat.toFixed(1);
}

function formatSignedAvgRp(avg: number): string {
  const rounded = Math.round(avg * 10) / 10;
  return formatSignedRp(rounded);
}

function teammatesCellLabel(card: RankedCard): string {
  switch (card.teammates.status) {
    case 'named':
      return card.teammates.members.map((m) => m.display_name).join('、') || '—';
    case 'hidden':
      return '未公开';
    case 'unknown':
      return '—';
  }
}

interface NormalizedPartyItem {
  stat: PartyStat;
  kind: PartyKind;
  pctLabel: string;
  pctNum: number;
  widthPct: number;
}

function buildNormalizedParty(partyBreakdown: PartyStat[]): NormalizedPartyItem[] {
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

export function ProfileView({
  snapshot,
  windowMode,
  onWindowModeChange,
  onSelectCard,
  onSelectTeammate,
  onRefresh,
  onBackToDashboard,
  onTryAlsNameLookup,
  onOpenImport,
  onOpenShare,
  onOpenExternal,
  onCopyText,
  isLoading,
}: ProfileViewProps) {
  const [activeSubTab, setActiveSubTab] = useState<ProfileSubTab>('overview');
  const [showIds, setShowIds] = useState(false);
  const [showOtherPreds, setShowOtherPreds] = useState(false);
  const [legendFilter, setLegendFilter] = useState('');

  useEffect(() => {
    setActiveSubTab('overview');
    setShowIds(false);
    setShowOtherPreds(false);
    setLegendFilter('');
  }, [snapshot.player.profile_key]);

  const metrics = windowMode === 'recent5' ? snapshot.metrics : snapshot.metrics_all;
  const allCards = snapshot.history.state === 'recorded' ? snapshot.history.cards : [];
  const visibleCards = windowMode === 'recent5' ? allCards.slice(0, 5) : allCards;

  const rankTheme = resolveRankTheme(snapshot.rank);
  const activeLegendMeta = resolveLegendMeta(snapshot.current_legend);
  const trackers = snapshot.equipped_trackers ?? [];
  const allLegends = snapshot.all_legends ?? [];
  const accountBadges = snapshot.account_badges ?? [];
  const legendBadges = snapshot.legend_badges ?? [];
  const grindSessions = snapshot.grind_sessions ?? [];
  const rankedLegends = snapshot.ranked_legends ?? [];
  const partyBreakdown = snapshot.party_breakdown ?? [];
  const splitFinishes = snapshot.split_finishes ?? [];
  const liveSquad = snapshot.live_squad ?? null;
  const observedTeammates = snapshot.observed_teammates ?? [];
  const rankedOverview = snapshot.ranked_overview ?? null;
  const career = snapshot.career_totals ?? null;

  const normalizedParty = useMemo(() => buildNormalizedParty(partyBreakdown), [partyBreakdown]);
  const totalPartyGames = useMemo(
    () => partyBreakdown.reduce((acc, p) => acc + p.games, 0),
    [partyBreakdown],
  );

  const hasCareerNumbers = Boolean(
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

  const hasRankedOverview = Boolean(
    rankedOverview &&
      (rankedOverview.games_7d !== null ||
        rankedOverview.net_rp_7d !== null ||
        rankedOverview.best_game !== null ||
        rankedOverview.worst_game !== null ||
        rankedOverview.pred_buffer_rp !== null),
  );

  const cosmeticItems = useMemo(() => {
    const c = snapshot.cosmetics;
    if (!c) return [];
    const list: { slot: string; name: string; rarity?: string | null }[] = [];
    if (c.skin) list.push({ slot: '角色皮肤', name: c.skin, rarity: c.skin_rarity });
    if (c.frame) list.push({ slot: '旗帜边框', name: c.frame, rarity: c.frame_rarity });
    if (c.pose) list.push({ slot: '旗帜姿势', name: c.pose, rarity: c.pose_rarity });
    if (c.intro) list.push({ slot: '开场白语音', name: c.intro, rarity: null });
    return list;
  }, [snapshot.cosmetics]);

  const filteredLegends = useMemo(() => {
    const q = legendFilter.trim().toLowerCase();
    if (!q) return allLegends;
    return allLegends.filter((leg) => {
      const zh = formatLegendName(leg.name).toLowerCase();
      return leg.name.toLowerCase().includes(q) || zh.includes(q);
    });
  }, [allLegends, legendFilter]);

  const grindSessionSummary = useMemo(() => {
    if (grindSessions.length === 0) return null;
    let totalGames = 0;
    let totalNetRp = 0;
    let bestSession = grindSessions[0]!;
    for (const s of grindSessions) {
      totalGames += s.games;
      totalNetRp += s.net_rp;
      if (s.net_rp > bestSession.net_rp) {
        bestSession = s;
      }
    }
    return {
      totalSessions: grindSessions.length,
      totalGames,
      totalNetRp,
      avgRpPerGame: Math.round(totalNetRp / Math.max(1, totalGames)),
      bestSessionRp: bestSession.net_rp,
      bestSessionGames: bestSession.games,
    };
  }, [grindSessions]);

  const rawBanReason = snapshot.ban_status?.last_ban_reason?.trim() || null;
  const banReasonZh = rawBanReason ? translateBanReason(rawBanReason) : null;
  const hasDisplayBanReason = Boolean(
    banReasonZh && banReasonZh !== '无' && banReasonZh !== '无封禁记录',
  );

  const profileEv = snapshot.evidence.find((e) => e.module === 'profile') ?? snapshot.evidence[0];
  const timeSummary = profileEv?.fetched_at_utc
    ? `同步于 ${formatLocalDateTime(profileEv.fetched_at_utc)}`
    : '在线实时快照';

  const hasNumericProfileKey = /^\d+$/.test(snapshot.player.profile_key);
  const isApexRanked = snapshot.player.source === 'apex_ranked';
  const maxCardDamage = Math.max(
    1,
    ...visibleCards.map((c) => (c.damage !== null ? c.damage : 0)),
  );
  const windowPosCount = visibleCards.filter((c) => c.rp_delta > 0).length;
  const windowNegCount = visibleCards.filter((c) => c.rp_delta < 0).length;

  const showLadderTag =
    snapshot.ladder_pos != null &&
    !(snapshot.rank ?? '').includes(`#${snapshot.ladder_pos}`);

  const analyticsCount =
    grindSessions.length +
    rankedLegends.length +
    splitFinishes.length +
    accountBadges.length +
    legendBadges.length +
    cosmeticItems.length;

  const careerDetailRows = useMemo(() => {
    if (!career) return [];
    const rows: { label: string; value: string }[] = [];
    if (career.games_played !== null) {
      rows.push({ label: '已记录场次', value: formatThousands(career.games_played) });
    }
    if (career.headshots != null) {
      rows.push({ label: '生涯爆头', value: formatThousands(career.headshots) });
    }
    if (career.revives != null) {
      rows.push({ label: '救援队友', value: formatThousands(career.revives) });
    }
    if (career.executions != null) {
      rows.push({ label: '终结数', value: formatThousands(career.executions) });
    }
    if (career.shield_damage != null) {
      rows.push({ label: '护盾伤害', value: formatThousands(career.shield_damage) });
    }
    return rows;
  }, [career]);

  function renderLiveTeammateRow(member: LobbyMember, keyPrefix: string) {
    return (
      <button
        key={`${keyPrefix}-${member.name}-${member.profile_slug ?? member.ladder_pos ?? 'x'}`}
        type="button"
        className="teammate-row"
        onClick={() => onSelectTeammate(member.name, snapshot.player.platform, member.profile_slug)}
        title={`点击查看 ${member.name} 的排位档案`}
      >
        <LegendAvatar legend={member.legend} size={30} />
        <div style={{ minWidth: 0, flex: '1 1 auto' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
            <span
              style={{
                fontWeight: 600,
                fontSize: 13,
                color: 'var(--text-primary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {member.name}
            </span>
            {member.ladder_pos != null && (
              <span
                className="tabular"
                style={{ fontSize: 11.5, color: 'var(--pred-gold)', flexShrink: 0 }}
              >
                #{member.ladder_pos}
              </span>
            )}
          </div>
          <div
            className="hint-text"
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {member.legend ? formatLegendName(member.legend) : '未知英雄'}
          </div>
        </div>
        <span
          className="tabular num-display"
          style={{
            color: 'var(--text-primary)',
            fontSize: 13,
            flexShrink: 0,
          }}
        >
          {formatThousands(member.rp)} RP
        </span>
      </button>
    );
  }

  function renderObservedTeammateRow(member: ObservedTeammate, idx: number) {
    return (
      <button
        key={`obs-${member.teammate_name}-${member.platform}-${idx}`}
        type="button"
        className="teammate-row"
        onClick={() => onSelectTeammate(member.teammate_name, member.platform, null)}
        title={`点击查看 ${member.teammate_name} 的排位档案`}
      >
        <LegendAvatar legend={member.last_legend} size={30} />
        <div style={{ minWidth: 0, flex: '1 1 auto' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
            <span
              style={{
                fontWeight: 600,
                fontSize: 13,
                color: 'var(--text-primary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {member.teammate_name}
            </span>
            {member.last_ladder_pos != null && (
              <span
                className="tabular"
                style={{ fontSize: 11.5, color: 'var(--pred-gold)', flexShrink: 0 }}
              >
                #{member.last_ladder_pos}
              </span>
            )}
          </div>
          <div
            className="hint-text"
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {member.last_legend ? formatLegendName(member.last_legend) : '未知英雄'}
            {member.last_rp != null ? ` · ${formatThousands(member.last_rp)} RP` : ''}
          </div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <div className="tabular num-display" style={{ fontSize: 12.5, color: 'var(--rp-pos)' }}>
            同队 {member.times_seen} 次
          </div>
          <div className="hint-text tabular" style={{ fontSize: 11 }} title={member.last_seen_utc}>
            {formatObservedTimeLocal(member.last_seen_utc)}
          </div>
        </div>
      </button>
    );
  }

  function renderPartySegmentedSection() {
    if (normalizedParty.length === 0) return null;
    return (
      <>
        <div
          className="party-segmented-bar"
          role="img"
          aria-label={normalizedParty
            .map((item) => `${translateParty(item.stat.party)} ${item.pctLabel}`)
            .join('，')}
        >
          {normalizedParty.map(({ stat, kind, pctLabel, widthPct }) =>
            widthPct > 0 ? (
              <div
                key={`seg-${stat.party}`}
                className={`party-seg ${kind}`}
                style={{ width: `${widthPct}%` }}
                title={`${translateParty(stat.party)} · ${stat.games} 局 · ${pctLabel}`}
              />
            ) : null,
          )}
        </div>

        <div className="party-breakdown-list">
          {normalizedParty.map(({ stat, kind, pctLabel }) => (
            <div key={`row-${stat.party}`} className="party-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <span className={`party-dot ${kind}`} aria-hidden="true" />
                <span style={{ fontWeight: 500, color: 'var(--text-primary)' }} title={stat.party}>
                  {translateParty(stat.party)}
                </span>
                <span className="tabular" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {stat.games} 局
                </span>
              </div>

              <span
                className="num-display tabular"
                style={{ fontSize: 13.5, color: 'var(--text-secondary)', textAlign: 'right' }}
              >
                {pctLabel}
              </span>

              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div
                  className={`num-display tabular ${
                    stat.net_rp > 0 ? 'rp-positive' : stat.net_rp < 0 ? 'rp-negative' : ''
                  }`}
                  style={{ fontSize: 13.5 }}
                >
                  {formatSignedRp(stat.net_rp)}
                </div>
                <div className="tabular" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  均 {formatSignedAvgRp(stat.avg_rp)}
                </div>
              </div>
            </div>
          ))}
        </div>
      </>
    );
  }

  return (
    <div className="profile-shell">
      {/* ====== Editorial Hero Header: Panoramic Banner + Full-Body Legend Cutout + Calm Identity Bar ====== */}
      <section className="profile-hero-v3" aria-label="玩家档案概览">
        <div className="profile-banner-stage">
          <SafeImage
            src={snapshot.legend_banner_url}
            alt={
              snapshot.current_legend
                ? `${formatLegendName(snapshot.current_legend)} 官方英雄横幅`
                : '玩家英雄横幅'
            }
            className="profile-banner-img"
            fallback={
              <div
                aria-hidden="true"
                style={{
                  width: '100%',
                  height: '100%',
                  background: `radial-gradient(640px 240px at 84% 24%, ${rankTheme.glow}, transparent 72%), radial-gradient(460px 220px at 14% 28%, ${activeLegendMeta.accentSoft}, transparent 72%), linear-gradient(135deg, #161b26 0%, #0d0f15 100%)`,
                }}
              />
            }
          />
          <div className="profile-banner-fade" aria-hidden="true" />

          {/* Restrained Top Action Bar */}
          <div className="profile-banner-topbar">
            <button type="button" className="btn btn-sm btn-ghost" onClick={onBackToDashboard}>
              ← 返回总览
            </button>
            <div className="row-actions" style={{ gap: 6 }}>
              {snapshot.namespace === 'live' && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={onRefresh}
                  disabled={isLoading}
                >
                  {isLoading ? '刷新中…' : '刷新实时数据'}
                </button>
              )}
              {isApexRanked && onTryAlsNameLookup && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => onTryAlsNameLookup(snapshot.player.display_name)}
                  title="通过 ALS 官方 API 按同名 EA ID 补查全英雄追踪器与生涯数据"
                >
                  用 ALS API 查同名 EA 账号
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() =>
                  isApexRanked
                    ? onOpenExternal(
                        'apex_ranked_player',
                        snapshot.apex_ranked_slug ?? snapshot.player.profile_key,
                      )
                    : snapshot.apex_ranked_slug
                      ? onOpenExternal('apex_ranked_player', snapshot.apex_ranked_slug)
                      : hasNumericProfileKey
                        ? onOpenExternal('als_match_history', snapshot.player.profile_key)
                        : onOpenExternal('als_profile_name', snapshot.player.display_name)
                }
              >
                打开原站
              </button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={onOpenImport}>
                粘贴导入
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={onOpenShare}
                disabled={visibleCards.length === 0}
                title={
                  visibleCards.length === 0
                    ? '当前无逐局记录，可先粘贴导入或查看猎杀榜玩家'
                    : '生成纯文本与 1200×675 PNG 战报'
                }
              >
                战报预览
              </button>
            </div>
          </div>

          {/* Unclipped Full-Body Legend Cutout */}
          <SafeImage
            src={snapshot.legend_icon_url}
            alt={
              snapshot.current_legend
                ? `${formatLegendName(snapshot.current_legend)} 角色立绘`
                : ''
            }
            className="profile-legend-cutout"
          />
        </div>

        {/* Clean Identity & Rank Showcase Bar */}
        <div className="profile-identity-bar">
          <div className="profile-identity" style={{ flex: '1 1 320px', minWidth: 0 }}>
            <div className={`profile-avatar-box ${snapshot.realtime?.is_online ? 'online' : ''}`}>
              <SafeImage
                src={snapshot.avatar_url}
                fallbackSrc={snapshot.legend_icon_url}
                alt={`${snapshot.player.display_name} 头像`}
                fallback={<LegendAvatar legend={snapshot.current_legend} size={74} showCode />}
              />
            </div>

            <div style={{ minWidth: 0, flex: '1 1 auto' }}>
              <div className="row-actions" style={{ gap: 8, alignItems: 'center' }}>
                {snapshot.club_tag && (
                  <span className="badge badge-warn">[{snapshot.club_tag}]</span>
                )}
                <h2 className="player-name" title={snapshot.player.display_name}>
                  {snapshot.player.display_name}
                </h2>
                <span className="badge">{snapshot.player.platform}</span>
                {snapshot.namespace === 'manual_import' && (
                  <span className="badge badge-warn">用户手动导入</span>
                )}
                {snapshot.realtime && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 12.5,
                      color: snapshot.realtime.is_in_game
                        ? 'var(--rp-pos)'
                        : snapshot.realtime.is_online
                          ? 'var(--text-secondary)'
                          : 'var(--text-muted)',
                      fontWeight: 500,
                    }}
                    title={snapshot.realtime.state_text}
                  >
                    <span
                      className={`dot ${
                        snapshot.realtime.is_in_game
                          ? 'dot-ok'
                          : snapshot.realtime.is_online
                            ? 'dot-partial'
                            : 'dot-muted'
                      }`}
                    />
                    <span>
                      {translatePresenceText(snapshot.realtime.state_text)}
                      {snapshot.realtime.party_full && snapshot.realtime.is_online ? ' · 满编' : ''}
                    </span>
                  </span>
                )}
              </div>

              <div
                style={{
                  marginTop: 7,
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: '4px 10px',
                  fontSize: 12.5,
                  color: 'var(--text-secondary)',
                }}
              >
                {showLadderTag && (
                  <span className="tabular num-display" style={{ color: 'var(--pred-gold)' }}>
                    #{snapshot.ladder_pos}
                  </span>
                )}
                {snapshot.account_level != null && (
                  <span
                    className="tabular"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                  >
                    <span className="num-display" style={{ color: 'var(--text-primary)' }}>
                      Lv.{snapshot.account_level}
                      {snapshot.prestige_level != null ? ` · P${snapshot.prestige_level}` : ''}
                    </span>
                    {snapshot.level_progress_pct != null && (
                      <span className="level-bar-mini" aria-hidden="true">
                        <span style={{ width: `${snapshot.level_progress_pct}%` }} />
                      </span>
                    )}
                  </span>
                )}
                {snapshot.current_legend && (
                  <span>
                    {formatLegendName(snapshot.current_legend)} · {activeLegendMeta.classZh}
                  </span>
                )}
                {snapshot.season && snapshot.split && (
                  <span className="tabular">
                    S{snapshot.season} 第 {snapshot.split} 赛段
                  </span>
                )}
                <span className="hint-text">
                  {profileEv?.source_label ?? snapshot.player.source} · {timeSummary}
                </span>
              </div>

              <div className="row-actions" style={{ marginTop: 6, gap: 4 }}>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setShowIds((v) => !v)}
                  aria-expanded={showIds}
                  style={{ paddingLeft: 6, paddingRight: 8, fontSize: 12 }}
                >
                  {showIds ? '收起 UID / 标识' : '查看 UID / 标识'}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => onCopyText(snapshot.player.display_name, '玩家昵称')}
                  style={{ paddingLeft: 8, paddingRight: 8, fontSize: 12 }}
                >
                  复制昵称
                </button>
                {snapshot.player.verified_uid && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => onCopyText(snapshot.player.verified_uid!, 'EA UID')}
                    style={{ paddingLeft: 8, paddingRight: 8, fontSize: 12 }}
                  >
                    复制 UID
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right: Rank Crest + Current RP */}
          <div className="rank-showcase">
            <SafeImage
              src={snapshot.rank_img_url}
              alt={snapshot.rank ?? '段位徽章'}
              fallback={<RankEmblem rank={snapshot.rank} size={56} />}
            />
            <div>
              <div style={{ fontSize: 12.5, color: rankTheme.secondary, fontWeight: 600 }}>
                {snapshot.rank ?? '段位未记录'}
              </div>
              <div className="hero-rp-big tabular num-display">
                {snapshot.current_rp !== null
                  ? `${formatThousands(snapshot.current_rp)} RP`
                  : '未记录'}
              </div>
              <div
                className="tabular"
                style={{
                  fontSize: 12,
                  color: 'var(--text-muted)',
                  marginTop: 3,
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 6,
                  alignItems: 'center',
                }}
              >
                <span>{snapshot.rank_top_percent ?? '当前 BR 排位积分'}</span>
                {(snapshot.rank_global_pos != null || snapshot.rank_global_percent) && (
                  <span>
                    · 全球
                    {snapshot.rank_global_pos != null
                      ? ` #${formatThousands(snapshot.rank_global_pos)}`
                      : ''}
                    {snapshot.rank_global_percent ? ` ${snapshot.rank_global_percent}` : ''}
                  </span>
                )}
                {rankedOverview?.pred_buffer_rp != null && (
                  <span
                    className={rankedOverview.pred_buffer_rp >= 0 ? 'rp-positive' : 'rp-negative'}
                  >
                    · 猎杀缓冲 {formatSignedRp(rankedOverview.pred_buffer_rp)}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Discreet Expandable UID & Identifiers Strip */}
        {showIds && (
          <div
            style={{
              padding: '10px 22px',
              borderTop: '1px solid var(--border-subtle)',
              display: 'flex',
              flexWrap: 'wrap',
              gap: '8px 16px',
              alignItems: 'center',
              fontSize: 12,
              color: 'var(--text-secondary)',
            }}
          >
            <span>
              档案标识：<code className="mono">{snapshot.player.profile_key}</code>
            </span>
            {snapshot.player.verified_uid && (
              <>
                <span>
                  EA UID：<code className="mono">{snapshot.player.verified_uid}</code>
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => onOpenExternal('very_apex_profile', snapshot.player.verified_uid)}
                >
                  在 VeryApex 核对
                </button>
              </>
            )}
            {snapshot.apex_ranked_slug && (
              <>
                <span>
                  猎杀档案：<code className="mono">{snapshot.apex_ranked_slug}</code>
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => onOpenExternal('apex_ranked_player', snapshot.apex_ranked_slug!)}
                >
                  在 ApexRanked 查看
                </button>
              </>
            )}
          </div>
        )}

        {/* Ultra-Clean Hairline Equipped Tracker Ribbon (Zero Boxed Pills) */}
        {trackers.length > 0 && (
          <div
            style={{
              padding: '9px 22px',
              borderTop: '1px solid var(--border-subtle)',
              display: 'flex',
              flexWrap: 'wrap',
              gap: '6px 20px',
              alignItems: 'center',
              fontSize: 12,
            }}
          >
            {trackers.map((t, i) => (
              <span
                key={`hero-trk-${t.label}-${i}`}
                style={{ display: 'inline-flex', alignItems: 'baseline', gap: 7 }}
              >
                <span style={{ color: 'var(--text-muted)' }} title={t.label}>
                  {translateTrackerLabel(t.label)}
                </span>
                <strong className="tabular num-display" style={{ fontSize: 13 }}>
                  {t.value}
                </strong>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* ====== Clean Underline Sub-Tabs ====== */}
      <div className="profile-subtabs" role="tablist" aria-label="玩家档案子视图">
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'overview'}
          className={`profile-subtab ${activeSubTab === 'overview' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('overview')}
        >
          <span>总览与对局</span>
          {liveSquad && <span className="dot dot-ok" aria-label="正在对局" />}
          {allCards.length > 0 && (
            <span className="tabular" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              {allCards.length}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'analytics'}
          className={`profile-subtab ${activeSubTab === 'analytics' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('analytics')}
        >
          <span>上分与徽章</span>
          {analyticsCount > 0 && (
            <span className="tabular" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              {analyticsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'legends'}
          className={`profile-subtab ${activeSubTab === 'legends' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('legends')}
        >
          <span>全英雄画廊</span>
          {allLegends.length > 0 && (
            <span className="tabular" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              {allLegends.length}
            </span>
          )}
        </button>
      </div>

      {/* =====================================================================
          SUB-TAB 1: 总览与对局 — 2-Column Editorial Layout (.profile-editorial-grid)
         ===================================================================== */}
      {activeSubTab === 'overview' && (
        <div className="profile-editorial-grid">
          {/* ====== Left Rail (356px): Squad & Party + Core Overview + Equipped Trackers ====== */}
          <aside className="profile-rail">
            {/* Card 1: 车队与组队分析 */}
            <section
              className="card"
              aria-label={liveSquad ? '当前实时车队与排位对局' : '车队与组队分析'}
            >
              {/* Case A: Live Squad Active */}
              {liveSquad ? (
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      marginBottom: 8,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                      <span className="dot dot-ok" aria-hidden="true" />
                      <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>实时对局车队</h3>
                    </div>
                    <span
                      className="hint-text tabular"
                      style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                    >
                      {formatMapName(liveSquad.map_name)} · {formatDurationMmSs(liveSquad.match_sec)}
                    </span>
                  </div>

                  <div
                    className="hint-text tabular"
                    style={{ marginBottom: 10, display: 'flex', flexWrap: 'wrap', gap: '2px 8px' }}
                  >
                    <span>{translateGameMode(liveSquad.game_mode)}</span>
                    {liveSquad.squads_left != null && <span>· 剩余 {liveSquad.squads_left} 队</span>}
                    <span>· 同局 {liveSquad.pred_density} 猎杀</span>
                    <span>· 热度 {formatHeatValue(liveSquad.difficulty_heat)}</span>
                  </div>

                  {liveSquad.squadmates.length > 0 ? (
                    <div className="teammate-list">
                      {liveSquad.squadmates.map((m) => renderLiveTeammateRow(m, 'mate'))}
                    </div>
                  ) : (
                    <p className="hint-text">当前对局暂未识别同队猎杀队友</p>
                  )}

                  {liveSquad.other_lobby_preds.length > 0 && (
                    <div
                      style={{
                        marginTop: 10,
                        paddingTop: 10,
                        borderTop: '1px solid var(--border-subtle)',
                      }}
                    >
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => setShowOtherPreds((v) => !v)}
                        aria-expanded={showOtherPreds}
                        style={{ width: '100%', justifyContent: 'space-between', padding: '5px 4px' }}
                      >
                        <span>查看同局其他猎杀 ({liveSquad.other_lobby_preds.length})</span>
                        <span style={{ color: 'var(--text-muted)' }}>
                          {showOtherPreds ? '收起' : '展开'}
                        </span>
                      </button>

                      {showOtherPreds && (
                        <div className="teammate-list" style={{ marginTop: 8 }}>
                          {liveSquad.other_lobby_preds.map((p) => renderLiveTeammateRow(p, 'opp'))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : observedTeammates.length > 0 ? (
                /* Case B: Observed Historical Teammates */
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      marginBottom: 10,
                    }}
                  >
                    <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>近期同队车队记录</h3>
                    <span className="hint-text tabular">{observedTeammates.length} 位</span>
                  </div>

                  <div className="teammate-list">
                    {observedTeammates.map((m, idx) => renderObservedTeammateRow(m, idx))}
                  </div>
                </div>
              ) : (
                /* Case C: Calm Single Row — Neither Live Nor Observed Yet */
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      marginBottom: 6,
                    }}
                  >
                    <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>实时车队</h3>
                  </div>
                  <p className="hint-text">当前未处于实时追踪对局 · 暂无历史同队记录</p>
                </div>
              )}

              {/* Apple-Style Segmented Solo / Duo / Trio Distribution */}
              {normalizedParty.length > 0 && (
                <div
                  style={{
                    marginTop: 14,
                    paddingTop: 14,
                    borderTop: '1px solid var(--border-subtle)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'baseline',
                      justifyContent: 'space-between',
                      gap: 8,
                      marginBottom: 10,
                    }}
                  >
                    <h4 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>排位组队分布</h4>
                    <span className="hint-text tabular">{totalPartyGames} 局</span>
                  </div>
                  {renderPartySegmentedSection()}
                </div>
              )}
            </section>

            {/* Card 2: 核心数据概览 (.kpi-grid-2x2 flush with bottom edges) */}
            {(hasRankedOverview || hasCareerNumbers) && (
              <section className="card" aria-label="核心数据概览">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>核心数据概览</h3>
                  {hasRankedOverview &&
                  rankedOverview &&
                  rankedOverview.worst_game !== null &&
                  rankedOverview.pred_buffer_rp != null ? (
                    <span
                      className={`tabular ${
                        rankedOverview.pred_buffer_rp >= 0 ? 'rp-positive' : 'rp-negative'
                      }`}
                      style={{ fontSize: 12, fontWeight: 500 }}
                    >
                      猎杀缓冲 {formatSignedRp(rankedOverview.pred_buffer_rp)} RP
                    </span>
                  ) : (
                    <span className="hint-text">
                      {hasRankedOverview ? '近 7 日排位' : '生涯追踪器汇总'}
                    </span>
                  )}
                </div>

                {hasRankedOverview && rankedOverview ? (
                  <div className="kpi-grid-2x2">
                    <div className="kpi-cell">
                      <div className="kpi-label">近 7 日场次</div>
                      <div className="kpi-value tabular num-display">
                        {rankedOverview.games_7d !== null ? `${rankedOverview.games_7d} 局` : '—'}
                      </div>
                    </div>

                    <div className="kpi-cell">
                      <div className="kpi-label">近 7 日净分</div>
                      <div
                        className={`kpi-value tabular num-display ${
                          (rankedOverview.net_rp_7d ?? 0) > 0
                            ? 'rp-positive'
                            : (rankedOverview.net_rp_7d ?? 0) < 0
                              ? 'rp-negative'
                              : ''
                        }`}
                      >
                        {rankedOverview.net_rp_7d !== null
                          ? formatSignedRp(rankedOverview.net_rp_7d)
                          : '—'}
                      </div>
                    </div>

                    <div className="kpi-cell">
                      <div className="kpi-label">最高单局</div>
                      <div className="kpi-value tabular num-display rp-positive">
                        {rankedOverview.best_game !== null
                          ? formatSignedRp(rankedOverview.best_game)
                          : '—'}
                      </div>
                    </div>

                    <div className="kpi-cell">
                      <div className="kpi-label">
                        {rankedOverview.worst_game !== null ? '最大扣分' : '猎杀缓冲分'}
                      </div>
                      <div
                        className={`kpi-value tabular num-display ${
                          rankedOverview.worst_game !== null
                            ? 'rp-negative'
                            : (rankedOverview.pred_buffer_rp ?? 0) >= 0
                              ? 'rp-positive'
                              : 'rp-negative'
                        }`}
                      >
                        {rankedOverview.worst_game !== null
                          ? formatSignedRp(rankedOverview.worst_game)
                          : rankedOverview.pred_buffer_rp !== null
                            ? formatSignedRp(rankedOverview.pred_buffer_rp)
                            : '—'}
                      </div>
                    </div>
                  </div>
                ) : (
                  career && (
                    <div className="kpi-grid-2x2">
                      <div className="kpi-cell">
                        <div className="kpi-label">生涯击杀</div>
                        <div className="kpi-value tabular num-display">
                          {formatThousands(career.kills)}
                        </div>
                      </div>

                      <div className="kpi-cell">
                        <div className="kpi-label">生涯伤害</div>
                        <div className="kpi-value tabular num-display">
                          {formatThousands(career.damage)}
                        </div>
                      </div>

                      <div className="kpi-cell">
                        <div className="kpi-label">生涯胜场</div>
                        <div className="kpi-value tabular num-display rp-positive">
                          {formatThousands(career.wins)}
                        </div>
                      </div>

                      <div className="kpi-cell">
                        <div className="kpi-label">K/D</div>
                        <div className="kpi-value tabular num-display">
                          {career.kd ?? '未记录'}
                        </div>
                      </div>
                    </div>
                  )
                )}
              </section>
            )}

            {/* Card 3: 当前英雄追踪器 (.kv-list / .kv-row — ZERO boxed pills!) */}
            {trackers.length > 0 && (
              <section className="card" aria-label="当前英雄追踪器">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    justifyContent: 'space-between',
                    gap: 8,
                    marginBottom: 10,
                  }}
                >
                  <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>当前英雄追踪器</h3>
                  {snapshot.current_legend && (
                    <span className="hint-text">{formatLegendName(snapshot.current_legend)}</span>
                  )}
                </div>

                <div className="kv-list">
                  {trackers.map((t, i) => (
                    <div key={`rail-trk-${t.label}-${i}`} className="kv-row">
                      <span className="kv-key" title={t.label}>
                        {translateTrackerLabel(t.label)}
                      </span>
                      <span
                        className="kv-val"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'baseline',
                          gap: 8,
                          justifyContent: 'flex-end',
                        }}
                      >
                        <strong className="num-display tabular" style={{ fontSize: 14 }}>
                          {t.value}
                        </strong>
                        {t.top_percent && (
                          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                            {t.top_percent}
                          </span>
                        )}
                        {t.rank_pos != null && (
                          <span
                            className="tabular"
                            style={{ fontSize: 11.5, color: 'var(--pred-gold)' }}
                          >
                            #{formatThousands(t.rank_pos)}
                          </span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </aside>

          {/* ====== Right Main Column: KPI Strip + RP Timeline + Match Table ====== */}
          <div className="profile-main-col">
            {visibleCards.length > 0 ? (
              <>
                {/* Unified Hairline KPI Strip (Zero Nested Boxes) */}
                <section className="kpi-strip" aria-label="近期排位窗口指标">
                  <div className="kpi-cell">
                    <div className="kpi-label">
                      <span>统计窗口场次</span>
                    </div>
                    <div className="kpi-value tabular num-display">{metrics.window_size} 条</div>
                    <div className="kpi-sub tabular">
                      加分 {windowPosCount} · 扣分 {windowNegCount}
                    </div>
                  </div>

                  <div className="kpi-cell">
                    <div className="kpi-label">
                      <span>已记录净 RP</span>
                    </div>
                    <div
                      className={`kpi-value tabular num-display ${
                        metrics.net_rp_delta > 0
                          ? 'rp-positive'
                          : metrics.net_rp_delta < 0
                            ? 'rp-negative'
                            : ''
                      }`}
                    >
                      {formatSignedRp(metrics.net_rp_delta)} RP
                    </div>
                    <div className="kpi-sub">逐条有符号分差累加</div>
                  </div>

                  <div className="kpi-cell">
                    <div className="kpi-label">
                      <span>平均已知伤害</span>
                      <span
                        className="tabular"
                        style={{ fontSize: 11, color: 'var(--text-muted)' }}
                        tabIndex={0}
                        aria-label={`伤害覆盖 ${metrics.damage.known_count}/${metrics.damage.sample_count}`}
                      >
                        {metrics.damage.known_count}/{metrics.damage.sample_count}
                      </span>
                    </div>
                    <div className="kpi-value tabular num-display">
                      {formatThousands(metrics.damage.average)}
                    </div>
                    <div className="kpi-sub tabular">
                      {metrics.damage.max !== null
                        ? `最高 ${formatThousands(metrics.damage.max)}`
                        : '当前来源未提供单局伤害'}
                    </div>
                  </div>

                  <div className="kpi-cell">
                    <div className="kpi-label">
                      <span>已记录击杀</span>
                      <span
                        className="tabular"
                        style={{ fontSize: 11, color: 'var(--text-muted)' }}
                        tabIndex={0}
                        aria-label={`击杀覆盖 ${metrics.kills.known_count}/${metrics.kills.sample_count}`}
                      >
                        {metrics.kills.known_count}/{metrics.kills.sample_count}
                      </span>
                    </div>
                    <div className="kpi-value tabular num-display">
                      {formatThousands(metrics.kills.total)}
                    </div>
                    <div className="kpi-sub tabular">
                      {metrics.kills.known_count > 0
                        ? `最高单局 ${formatThousands(metrics.kills.max)}`
                        : '当前来源未提供单局击杀'}
                    </div>
                  </div>
                </section>

                <RpTimeline
                  cards={visibleCards}
                  currentRp={snapshot.current_rp}
                  gapWarning={metrics.rp_gap_warning}
                />

                {/* ONLY <table> on Tab 1 so T20 Enter-to-open-drawer works cleanly */}
                <section className="card" aria-label="排位明细列表">
                  <div className="card-header">
                    <div>
                      <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
                        {windowMode === 'recent5'
                          ? `近期排位明细（最近 ${visibleCards.length} 局）`
                          : `近期排位明细（全部可见 ${visibleCards.length} 局）`}
                      </h3>
                      <p className="hint-text">点击任意行或按 Enter 打开单局排位详情抽屉</p>
                    </div>
                    {allCards.length > 5 && (
                      <div className="mode-switch" role="group" aria-label="统计窗口切换">
                        <button
                          type="button"
                          className={windowMode === 'recent5' ? 'active' : ''}
                          onClick={() => onWindowModeChange('recent5')}
                        >
                          最近 5 条
                        </button>
                        <button
                          type="button"
                          className={windowMode === 'all_visible' ? 'active' : ''}
                          onClick={() => onWindowModeChange('all_visible')}
                        >
                          全部可见 ({allCards.length})
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="table-wrap">
                    <table className="match-table">
                      <thead>
                        <tr>
                          <th>时间</th>
                          <th>英雄</th>
                          <th className="col-secondary">
                            {isApexRanked ? '地图 · 组队' : '时长 · 地图'}
                          </th>
                          <th className="num-col">分差</th>
                          <th className="num-col">赛后 RP</th>
                          {!isApexRanked && <th className="num-col">击杀</th>}
                          {!isApexRanked && <th className="num-col">伤害</th>}
                          {!isApexRanked && <th className="col-secondary">队友</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {visibleCards.map((card) => {
                          const isGain = card.rp_delta >= 0;
                          const dmgPct =
                            card.damage !== null
                              ? Math.min(100, Math.round((card.damage / maxCardDamage) * 100))
                              : 0;
                          return (
                            <tr
                              key={`${card.display_order}-${card.rp_delta}-${card.rp_after ?? 'na'}`}
                              className={isGain ? 'row-gain' : 'row-loss'}
                              tabIndex={0}
                              onClick={() => onSelectCard(card)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  onSelectCard(card);
                                }
                              }}
                            >
                              <td
                                className="tabular"
                                style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}
                                title={card.ended_at_utc ?? card.observed_label ?? undefined}
                              >
                                {card.ended_at_utc
                                  ? formatLocalDateTime(card.ended_at_utc)
                                  : card.observed_label
                                    ? formatObservedTimeLocal(card.observed_label)
                                    : `最近第 ${card.display_order} 条`}
                              </td>
                              <td>
                                <div className="legend-cell">
                                  <SafeImage
                                    src={card.legend_icon_url}
                                    alt=""
                                    className="lb-avatar"
                                    style={{
                                      width: 28,
                                      height: 28,
                                      borderRadius: 6,
                                      objectFit: 'contain',
                                    }}
                                    fallback={<LegendAvatar legend={card.legend} size={28} />}
                                  />
                                  <span style={{ fontWeight: 600 }}>
                                    {formatLegendName(card.legend)}
                                  </span>
                                </div>
                              </td>
                              <td
                                className="col-secondary"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                {isApexRanked ? (
                                  <span>
                                    {card.map ? formatMapName(card.map) : '—'}
                                    {card.party ? ` · ${translateParty(card.party)}` : ''}
                                  </span>
                                ) : (
                                  <span className="tabular">
                                    {formatDurationMmSs(card.duration_s)}
                                    {card.map ? ` · ${formatMapName(card.map)}` : ''}
                                    {card.party ? ` · ${translateParty(card.party)}` : ''}
                                  </span>
                                )}
                              </td>
                              <td className="num-col tabular">
                                <span
                                  className={`rp-delta-pill tabular num-display ${
                                    isGain ? 'pos' : 'neg'
                                  }`}
                                >
                                  {formatSignedRp(card.rp_delta)}
                                </span>
                              </td>
                              <td
                                className="num-col tabular num-display"
                                style={{ fontWeight: 600 }}
                              >
                                {formatThousands(card.rp_after)}
                              </td>
                              {!isApexRanked && (
                                <td className="num-col tabular">
                                  {card.kills !== null ? card.kills : '—'}
                                </td>
                              )}
                              {!isApexRanked && (
                                <td className="num-col tabular">
                                  <div>{card.damage !== null ? formatThousands(card.damage) : '—'}</div>
                                  {card.damage !== null && (
                                    <div className="damage-cell-bar" aria-hidden="true">
                                      <div
                                        className="damage-cell-fill"
                                        style={{ width: `${dmgPct}%` }}
                                      />
                                    </div>
                                  )}
                                </td>
                              )}
                              {!isApexRanked && (
                                <td
                                  className="col-secondary"
                                  style={{ color: 'var(--text-muted)', fontSize: 12 }}
                                >
                                  {teammatesCellLabel(card)}
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            ) : (
              <>
                {snapshot.history.state === 'empty_split' && (
                  <section className="card" aria-label="本赛段排位记录为空">
                    <div className="row-actions" style={{ justifyContent: 'space-between' }}>
                      <div>
                        <h3 style={{ margin: '0 0 4px', fontSize: 15 }}>
                          当前赛段没有已记录的排位
                        </h3>
                        <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: 13 }}>
                          {snapshot.history.reason}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={onOpenImport}
                      >
                        粘贴导入排位卡
                      </button>
                    </div>
                  </section>
                )}

                {snapshot.history.state === 'unavailable' && (
                  <section className="card" aria-label="逐局排位记录说明">
                    <div className="row-actions" style={{ justifyContent: 'space-between' }}>
                      <div>
                        <h3 style={{ margin: '0 0 4px', fontSize: 15 }}>个人逐局排位记录</h3>
                        <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: 13 }}>
                          {snapshot.history.message}
                        </p>
                      </div>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            hasNumericProfileKey
                              ? onOpenExternal('als_match_history', snapshot.player.profile_key)
                              : onOpenExternal('als_profile_name', snapshot.player.display_name)
                          }
                        >
                          打开原站 Match history
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={onOpenImport}
                        >
                          粘贴导入排位卡
                        </button>
                      </div>
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 2: 上分与徽章 (Sessions + Party & Legend Bars + Splits + Cosmetics/Badges/Evidence)
         ===================================================================== */}
      {activeSubTab === 'analytics' && (
        <>
          {/* 上分会话记录 */}
          {grindSessions.length > 0 && (
            <section className="card" aria-label="上分场次会话记录">
              <div className="card-header">
                <div>
                  <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
                    上分会话记录（{grindSessions.length} 段）
                  </h3>
                  <p className="hint-text">
                    按本地时间汇总连续排位时段的净收益、加分率、极值与场均表现
                  </p>
                </div>
              </div>

              {grindSessionSummary && (
                <div
                  className="kpi-strip"
                  style={{ marginBottom: 16 }}
                  aria-label="上分会话汇总统计"
                >
                  <div className="kpi-cell">
                    <div className="kpi-label">总会话数</div>
                    <div className="kpi-value tabular num-display">
                      {grindSessionSummary.totalSessions} 段
                    </div>
                    <div className="kpi-sub">连续上分时段</div>
                  </div>

                  <div className="kpi-cell">
                    <div className="kpi-label">总对局数</div>
                    <div className="kpi-value tabular num-display">
                      {formatThousands(grindSessionSummary.totalGames)} 局
                    </div>
                    <div className="kpi-sub">会话累计排位</div>
                  </div>

                  <div className="kpi-cell">
                    <div className="kpi-label">累计净分</div>
                    <div
                      className={`kpi-value tabular num-display ${
                        grindSessionSummary.totalNetRp > 0
                          ? 'rp-positive'
                          : grindSessionSummary.totalNetRp < 0
                            ? 'rp-negative'
                            : ''
                      }`}
                    >
                      {formatSignedRp(grindSessionSummary.totalNetRp)} RP
                    </div>
                    <div className="kpi-sub tabular">
                      场均 {formatSignedRp(grindSessionSummary.avgRpPerGame)} RP
                    </div>
                  </div>

                  <div className="kpi-cell">
                    <div className="kpi-label">单次最佳会话</div>
                    <div
                      className={`kpi-value tabular num-display ${
                        grindSessionSummary.bestSessionRp > 0
                          ? 'rp-positive'
                          : grindSessionSummary.bestSessionRp < 0
                            ? 'rp-negative'
                            : ''
                      }`}
                    >
                      {formatSignedRp(grindSessionSummary.bestSessionRp)} RP
                    </div>
                    <div className="kpi-sub tabular">
                      共 {grindSessionSummary.bestSessionGames} 局
                    </div>
                  </div>
                </div>
              )}

              <div className="session-list">
                {grindSessions.map((s, idx) => {
                  const statusZh = translateSessionStatus(s.status);
                  const isActive = isSessionActiveStatus(s.status, statusZh);
                  const ratio = parseSessionPosNeg(s.pos_neg_label);
                  const avgRpPerGame = Math.round(s.net_rp / Math.max(1, s.games));
                  const startLocal = formatObservedTimeLocal(s.started_label);
                  const durationZh = formatDurationTextZh(s.length_label);

                  return (
                    <article
                      key={`${s.started_label}-${idx}`}
                      className={`session-card ${s.net_rp >= 0 ? 'gain' : 'loss'}`}
                    >
                      <div className="session-meta">
                        <div className="row-actions" style={{ gap: 8 }}>
                          <span
                            className="tabular"
                            style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}
                            title={s.started_label}
                          >
                            {startLocal}
                          </span>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              fontSize: 12,
                              color: isActive ? 'var(--rp-pos)' : 'var(--text-muted)',
                              fontWeight: 500,
                            }}
                            title={s.status}
                          >
                            {isActive && <span className="dot dot-ok" aria-hidden="true" />}
                            {statusZh}
                          </span>
                        </div>
                        <div
                          className="tabular"
                          style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}
                          title={s.length_label}
                        >
                          {durationZh} · 共 {s.games} 局
                        </div>
                      </div>

                      <div className="session-perf">
                        {ratio ? (
                          <>
                            <div
                              className="tabular"
                              style={{
                                fontSize: 12.5,
                                color: 'var(--text-secondary)',
                                fontWeight: 500,
                              }}
                            >
                              {ratio.pos} 局加分 · {ratio.neg} 局扣分 · 加分率 {ratio.gainPct}%
                            </div>
                            <div
                              className="session-ratio-bar"
                              role="progressbar"
                              aria-valuenow={ratio.gainPct}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-label={`加分率 ${ratio.gainPct}%`}
                            >
                              <div
                                className="session-ratio-pos"
                                style={{ width: `${ratio.gainPct}%` }}
                              />
                            </div>
                          </>
                        ) : (
                          <div
                            className="tabular"
                            style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}
                          >
                            正负局分布：{s.pos_neg_label}
                          </div>
                        )}

                        <div
                          className="tabular"
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            gap: '4px 12px',
                            fontSize: 12,
                            color: 'var(--text-muted)',
                          }}
                        >
                          <span>
                            最高{' '}
                            <strong className="num-display rp-positive">
                              {formatSignedRp(s.best_gain)}
                            </strong>
                          </span>
                          <span>
                            {s.worst_loss === 0 ? (
                              '无扣分'
                            ) : (
                              <>
                                最低{' '}
                                <strong className="num-display rp-negative">
                                  {formatSignedRp(s.worst_loss)}
                                </strong>
                              </>
                            )}
                          </span>
                        </div>
                      </div>

                      <div className="session-rp-col">
                        <div
                          className={`session-net-rp tabular num-display ${
                            s.net_rp > 0 ? 'rp-positive' : s.net_rp < 0 ? 'rp-negative' : ''
                          }`}
                        >
                          {formatSignedRp(s.net_rp)} RP
                        </div>
                        <div className="hint-text tabular">
                          场均 {formatSignedRp(avgRpPerGame)} RP
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* 排位组队分布 (Apple-Style Segmented Bar) */}
          {normalizedParty.length > 0 && (
            <section className="card" aria-label="单排双排三排分布统计">
              <div className="card-header">
                <div>
                  <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>排位组队分布</h3>
                  <p className="hint-text">三排 / 双排 / 单排场次占比与场均净分效率</p>
                </div>
                <span className="hint-text tabular">共 {totalPartyGames} 局</span>
              </div>
              {renderPartySegmentedSection()}
            </section>
          )}

          {/* 各英雄排位效率 (.legend-bar-list / .legend-bar-row) */}
          {rankedLegends.length > 0 && (
            <section className="card" aria-label="排位英雄上分效率">
              <div className="card-header">
                <div>
                  <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
                    各英雄排位效率（{rankedLegends.length} 名英雄）
                  </h3>
                  <p className="hint-text">各英雄排位出场占比、累计净分与场均收益</p>
                </div>
              </div>

              <div className="legend-bar-list">
                {rankedLegends.map((rl) => {
                  const pctLabel = cleanSharePct(rl.share_label);
                  const pctNum = parseSharePctValue(rl.share_label);
                  const barWidth = pctNum > 0 ? Math.max(2, pctNum) : 0;

                  return (
                    <div key={rl.legend} className="legend-bar-row">
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 9,
                          minWidth: 0,
                        }}
                      >
                        <LegendAvatar legend={rl.legend} size={26} />
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontWeight: 600,
                              fontSize: 13,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {formatLegendName(rl.legend)}
                          </div>
                          <div className="hint-text tabular">{rl.games} 局</div>
                        </div>
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          minWidth: 0,
                        }}
                      >
                        <div className="legend-bar-track" style={{ flex: '1 1 auto' }}>
                          <div
                            className={`legend-bar-fill ${rl.net_rp < 0 ? 'neg' : ''}`}
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>
                        <span
                          className="num-display tabular"
                          style={{
                            fontSize: 12.5,
                            color: 'var(--text-secondary)',
                            minWidth: 36,
                            textAlign: 'right',
                            flexShrink: 0,
                          }}
                        >
                          {pctLabel}
                        </span>
                      </div>

                      <div
                        className={`num-display tabular ${
                          rl.net_rp > 0 ? 'rp-positive' : rl.net_rp < 0 ? 'rp-negative' : ''
                        }`}
                        style={{ fontSize: 13.5, textAlign: 'right' }}
                      >
                        {formatSignedRp(rl.net_rp)} RP
                      </div>

                      <div
                        className="hint-text tabular"
                        style={{ textAlign: 'right' }}
                      >
                        均 {formatSignedAvgRp(rl.avg_rp)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 历史赛季结算段位 */}
          {splitFinishes.length > 0 && (
            <section className="card" aria-label="历史赛段结算成绩">
              <div className="card-header">
                <div>
                  <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
                    历史赛季结算段位（{splitFinishes.length} 个赛段）
                  </h3>
                  <p className="hint-text">过往赛季与赛段的最终结算积分及天梯排名</p>
                </div>
              </div>

              <div className="table-wrap">
                <table className="match-table">
                  <thead>
                    <tr>
                      <th>赛季 / 赛段</th>
                      <th className="num-col">最终 RP</th>
                      <th className="num-col">天梯排名</th>
                      <th className="col-secondary num-col">最后记录时间</th>
                    </tr>
                  </thead>
                  <tbody>
                    {splitFinishes.map((sf, idx) => (
                      <tr key={`${sf.split_label}-${idx}`} style={{ cursor: 'default' }}>
                        <td style={{ fontWeight: 600 }} title={sf.split_label}>
                          {translateSplitLabel(sf.split_label)}
                        </td>
                        <td className="num-col tabular num-display" style={{ fontWeight: 600 }}>
                          {formatThousands(sf.rp)} RP
                        </td>
                        <td
                          className="num-col tabular num-display"
                          style={{ color: 'var(--pred-gold)', fontWeight: 600 }}
                        >
                          {sf.position_label}
                        </td>
                        <td
                          className="col-secondary num-col tabular"
                          style={{ color: 'var(--text-secondary)' }}
                          title={sf.last_seen_utc}
                        >
                          {formatObservedTimeLocal(sf.last_seen_utc)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* 外观与徽章 + 账号状态与数据来源凭据 */}
          <section className="card" aria-label="外观与徽章">
            <div className="card-header">
              <div>
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>外观与徽章</h3>
                <p className="hint-text">当前英雄装扮、已装备徽章与账号状态凭据</p>
              </div>
              {isApexRanked &&
                onTryAlsNameLookup &&
                !accountBadges.length &&
                !cosmeticItems.length && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => onTryAlsNameLookup(snapshot.player.display_name)}
                  >
                    补查 ALS 徽章与装扮
                  </button>
                )}
            </div>

            {/* Clean Hairline Cosmetics List with Rarity Color Text */}
            {cosmeticItems.length > 0 && (
              <div
                role="region"
                aria-label="当前英雄装扮配置"
                style={{ marginBottom: 18 }}
              >
                <div
                  style={{
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: 'var(--text-secondary)',
                    marginBottom: 8,
                  }}
                >
                  当前英雄装扮 · {formatLegendName(snapshot.current_legend)}
                </div>

                <div className="kv-list">
                  {cosmeticItems.map((item) => {
                    const rarity = resolveRarityDisplay(item.rarity);
                    return (
                      <div key={item.slot} className="kv-row">
                        <span className="kv-key">{item.slot}</span>
                        <span
                          className="kv-val"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'baseline',
                            gap: 10,
                            justifyContent: 'flex-end',
                          }}
                        >
                          <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>
                            {item.name}
                          </span>
                          <span
                            style={{ fontSize: 12, fontWeight: 500, color: rarity.color }}
                            title={item.rarity ?? undefined}
                          >
                            {rarity.label}
                          </span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Clean Calm Translated Badges */}
            {(accountBadges.length > 0 || legendBadges.length > 0) && (
              <div
                role="region"
                aria-label="账号与英雄徽章展示"
                style={{
                  paddingTop: cosmeticItems.length > 0 ? 16 : 0,
                  borderTop: cosmeticItems.length > 0 ? '1px solid var(--border-subtle)' : 'none',
                  marginBottom: 18,
                }}
              >
                {accountBadges.length > 0 && (
                  <div style={{ marginBottom: legendBadges.length > 0 ? 14 : 0 }}>
                    <div
                      style={{
                        fontSize: 12.5,
                        fontWeight: 600,
                        color: 'var(--text-secondary)',
                        marginBottom: 8,
                      }}
                    >
                      账号徽章（{accountBadges.length}）
                    </div>
                    <div className="badge-pill-grid">
                      {accountBadges.map((b, i) => (
                        <span
                          key={`acc-${b.name}-${i}`}
                          className="badge"
                          style={{ padding: '4px 10px', fontSize: 12.5 }}
                          title={b.name}
                        >
                          <span style={{ color: 'var(--text-primary)' }}>
                            {translateBadgeName(b.name)}
                          </span>
                          {b.value > 0 && (
                            <span
                              className="tabular num-display"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {formatThousands(b.value)}
                            </span>
                          )}
                          {b.category && (
                            <span
                              style={{ fontSize: 11, color: 'var(--text-muted)' }}
                              title={b.category}
                            >
                              · {translateBadgeCategory(b.category)}
                            </span>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {legendBadges.length > 0 && (
                  <div>
                    <div
                      style={{
                        fontSize: 12.5,
                        fontWeight: 600,
                        color: 'var(--text-secondary)',
                        marginBottom: 8,
                      }}
                    >
                      英雄旗帜徽章（{legendBadges.length}）
                    </div>
                    <div className="badge-pill-grid">
                      {legendBadges.map((b, i) => (
                        <span
                          key={`leg-${b.name}-${i}`}
                          className="badge"
                          style={{ padding: '4px 10px', fontSize: 12.5 }}
                          title={b.name}
                        >
                          <span style={{ color: 'var(--text-primary)' }}>
                            {translateBadgeName(b.name)}
                          </span>
                          {b.value > 0 && (
                            <span
                              className="tabular num-display"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {formatThousands(b.value)}
                            </span>
                          )}
                          {b.category && (
                            <span
                              style={{ fontSize: 11, color: 'var(--text-muted)' }}
                              title={b.category}
                            >
                              · {translateBadgeCategory(b.category)}
                            </span>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Account Status & Evidence Footer */}
            <div
              role="region"
              aria-label="账号状态与数据来源凭据"
              style={{
                paddingTop:
                  cosmeticItems.length > 0 || accountBadges.length > 0 || legendBadges.length > 0
                    ? 16
                    : 0,
                borderTop:
                  cosmeticItems.length > 0 || accountBadges.length > 0 || legendBadges.length > 0
                    ? '1px solid var(--border-subtle)'
                    : 'none',
              }}
            >
              <div
                style={{
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                  marginBottom: 8,
                }}
              >
                账号状态与数据来源凭据
              </div>

              <div className="kv-list">
                <div className="kv-row">
                  <span className="kv-key">封禁状态</span>
                  <span className="kv-val">
                    {snapshot.ban_status ? (
                      snapshot.ban_status.is_active ? (
                        <span className="rp-negative" title={rawBanReason ?? undefined}>
                          活跃封禁中 · 剩余 {formatBanRemaining(snapshot.ban_status.remaining_seconds)}
                          {hasDisplayBanReason ? `（${banReasonZh}）` : ''}
                        </span>
                      ) : (
                        <span className="rp-positive" title={rawBanReason ?? undefined}>
                          账号状态正常
                          {hasDisplayBanReason ? ` · 历史冷却：${banReasonZh}` : ''}
                        </span>
                      )
                    ) : (
                      <span style={{ color: 'var(--text-muted)' }}>当前数据源未返回封禁状态</span>
                    )}
                  </span>
                </div>

                <div className="kv-row">
                  <span className="kv-key">天梯 / 全球位置</span>
                  <span className="kv-val tabular">
                    {snapshot.ladder_pos != null ? `天梯 #${snapshot.ladder_pos}` : '未入猎杀榜'}
                    {snapshot.rank_top_percent ? ` · 平台 ${snapshot.rank_top_percent}` : ''}
                    {snapshot.rank_global_pos != null
                      ? ` · 全球 #${formatThousands(snapshot.rank_global_pos)}`
                      : ''}
                    {snapshot.rank_global_percent ? ` (${snapshot.rank_global_percent})` : ''}
                  </span>
                </div>

                <div className="kv-row">
                  <span className="kv-key">档案标识</span>
                  <span className="kv-val">
                    <code className="mono">{snapshot.player.profile_key}</code>
                    {snapshot.player.verified_uid && (
                      <span style={{ marginLeft: 10 }}>
                        EA UID：<code className="mono">{snapshot.player.verified_uid}</code>
                      </span>
                    )}
                  </span>
                </div>

                <div className="kv-row">
                  <span className="kv-key">数据来源</span>
                  <span
                    className="kv-val"
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '4px 12px',
                      justifyContent: 'flex-end',
                    }}
                  >
                    {snapshot.evidence.map((ev, idx) => (
                      <span
                        key={`${ev.module}-${ev.source}-${idx}`}
                        className="tabular"
                        style={{
                          fontSize: 12,
                          color: ev.stale ? 'var(--warn-amber)' : 'var(--text-secondary)',
                        }}
                      >
                        {ev.source_label}（{ev.module}）
                        {ev.fetched_at_utc ? ` · ${formatLocalDateTime(ev.fetched_at_utc)}` : ''}
                        {ev.stale ? ' · 缓存' : ''}
                      </span>
                    ))}
                  </span>
                </div>
              </div>

              {snapshot.warnings.length > 0 && (
                <div
                  style={{
                    marginTop: 12,
                    paddingTop: 10,
                    borderTop: '1px solid var(--border-subtle)',
                    fontSize: 12,
                    color: 'var(--warn-amber)',
                  }}
                >
                  {snapshot.warnings.map((w, idx) => (
                    <div key={idx}>• {w}</div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </>
      )}

      {/* =====================================================================
          SUB-TAB 3: 全英雄画廊 (Unified Career Totals + Unclipped Portrait Gallery)
         ===================================================================== */}
      {activeSubTab === 'legends' && (
        <>
          {/* Unified Career Totals */}
          <section className="card" aria-label="账号完整生涯统计">
            <div className="card-header">
              <div>
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
                  账号生涯累计统计
                </h3>
                <p className="hint-text">全英雄追踪器累计击杀、伤害、胜场与专项统计</p>
              </div>
              {!hasCareerNumbers && isApexRanked && onTryAlsNameLookup && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => onTryAlsNameLookup(snapshot.player.display_name)}
                >
                  补查 ALS 完整生涯数据
                </button>
              )}
            </div>

            {hasCareerNumbers && career ? (
              <>
                <div className="kpi-strip">
                  <div className="kpi-cell">
                    <div className="kpi-label">生涯 BR 击杀</div>
                    <div className="kpi-value tabular num-display">
                      {formatThousands(career.kills)}
                    </div>
                  </div>

                  <div className="kpi-cell">
                    <div className="kpi-label">生涯 BR 伤害</div>
                    <div className="kpi-value tabular num-display">
                      {formatThousands(career.damage)}
                    </div>
                  </div>

                  <div className="kpi-cell">
                    <div className="kpi-label">生涯 BR 胜场</div>
                    <div className="kpi-value tabular num-display rp-positive">
                      {formatThousands(career.wins)}
                    </div>
                  </div>

                  <div className="kpi-cell">
                    <div className="kpi-label">追踪器 K/D</div>
                    <div className="kpi-value tabular num-display">
                      {career.kd ?? '未记录'}
                    </div>
                  </div>
                </div>

                {careerDetailRows.length > 0 && (
                  <div className="kv-list" style={{ marginTop: 14 }}>
                    {careerDetailRows.map((row) => (
                      <div key={row.label} className="kv-row">
                        <span className="kv-key">{row.label}</span>
                        <span className="kv-val tabular num-display" style={{ fontSize: 14 }}>
                          {row.value}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="hint-text">
                当前数据源未返回全英雄生涯汇总；如该玩家为猎杀榜条目，可点击右上角通过 ALS 官方 API 按 EA 昵称补查。
              </p>
            )}
          </section>

          {/* Searchable Unclipped Full-Portrait Gallery */}
          <section className="card" aria-label="全英雄完整立绘画廊">
            <div className="card-header">
              <div>
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
                  全英雄画廊（{allLegends.length} 名已记录英雄）
                </h3>
                <p className="hint-text">完整无裁剪官方英雄立绘与已装备追踪器明细</p>
              </div>

              {allLegends.length > 0 && (
                <input
                  type="search"
                  className="text-input"
                  style={{ maxWidth: 240, flex: '0 1 240px', padding: '6px 11px' }}
                  value={legendFilter}
                  onChange={(e) => setLegendFilter(e.target.value)}
                  placeholder="筛选英雄（中文 / 英文）…"
                  aria-label="筛选英雄画廊"
                />
              )}
            </div>

            {allLegends.length === 0 ? (
              <div
                style={{
                  padding: '14px 0 2px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <p className="hint-text">
                  当前快照未包含全英雄追踪器列表。使用 ALS 官方 API 查询 EA 账号即可展示完整英雄立绘与追踪器画廊。
                </p>
                {isApexRanked && onTryAlsNameLookup && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => onTryAlsNameLookup(snapshot.player.display_name)}
                  >
                    用 ALS API 查同名 EA 账号
                  </button>
                )}
              </div>
            ) : filteredLegends.length === 0 ? (
              <p className="hint-text">未找到匹配 “{legendFilter}” 的英雄。</p>
            ) : (
              <div className="legend-portrait-grid">
                {filteredLegends.map((leg) => {
                  const legMeta = resolveLegendMeta(leg.name);
                  const zhName = formatLegendName(leg.name);
                  return (
                    <article key={leg.name} className="legend-portrait-card">
                      <div
                        className="legend-portrait-stage"
                        style={{
                          background: `radial-gradient(circle at 50% 82%, ${legMeta.accentSoft}, rgba(10, 12, 18, 0.96) 76%)`,
                        }}
                      >
                        <SafeImage
                          src={leg.icon_url}
                          alt={`${zhName} 完整立绘`}
                          fallback={
                            <div style={{ marginBottom: 24 }}>
                              <LegendAvatar legend={leg.name} size={74} showCode />
                            </div>
                          }
                        />
                      </div>

                      <div className="legend-portrait-body">
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'baseline',
                            justifyContent: 'space-between',
                            gap: 8,
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 600, fontSize: 15 }}>{zhName}</div>
                            <div className="hint-text">{leg.name}</div>
                          </div>
                          <span
                            style={{
                              color: legMeta.accent,
                              fontSize: 11.5,
                              fontWeight: 500,
                            }}
                          >
                            {legMeta.classZh}
                          </span>
                        </div>

                        {leg.trackers.length > 0 ? (
                          <div className="kv-list" style={{ marginTop: 4 }}>
                            {leg.trackers.map((t, idx) => (
                              <div key={`${leg.name}-${t.label}-${idx}`} className="kv-row">
                                <span className="kv-key" title={t.label}>
                                  {translateTrackerLabel(t.label)}
                                </span>
                                <span
                                  className="kv-val"
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'baseline',
                                    gap: 6,
                                    justifyContent: 'flex-end',
                                  }}
                                >
                                  <strong className="tabular num-display" style={{ fontSize: 13 }}>
                                    {t.value}
                                  </strong>
                                  {t.top_percent && (
                                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                      {t.top_percent}
                                    </span>
                                  )}
                                  {t.rank_pos != null && (
                                    <span
                                      className="tabular"
                                      style={{ fontSize: 11, color: 'var(--pred-gold)' }}
                                    >
                                      #{formatThousands(t.rank_pos)}
                                    </span>
                                  )}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="hint-text" style={{ marginTop: 4 }}>
                            暂无已装备追踪器数据
                          </p>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
