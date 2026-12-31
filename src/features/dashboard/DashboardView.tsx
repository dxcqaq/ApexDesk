import { useEffect, useMemo, useState } from 'react';

import {
  formatDurationMmSs,
  formatLegendName,
  formatMapName,
  formatSignedRp,
  formatThousands,
  translateGameMode,
  translateParty,
  translatePresenceText,
} from '../../api/legends';
import type {
  ApiKeyStatus,
  LeaderboardEntry,
  LeaderboardPage,
  LiveLobbiesSnapshot,
  LobbyMember,
  MapRotationSnapshot,
  Platform,
  PredatorCapSnapshot,
  RecentQueryEntry,
} from '../../api/types';
import { LegendAvatar } from '../../components/LegendAvatar';
import { RankEmblem } from '../../components/RankEmblem';
import { SafeImage } from '../../components/SafeImage';
import { groupLobbyMembers, resolveLobbyHeat } from '../lobbies/LobbiesView';

export interface DashboardViewProps {
  apiKeyStatus: ApiKeyStatus | null;
  predatorCap: PredatorCapSnapshot | null;
  rotations: MapRotationSnapshot[];
  topLeaderboard: LeaderboardPage | null;
  liveLobbies: LiveLobbiesSnapshot | null;
  recentQueries: RecentQueryEntry[];
  loadingDash: boolean;
  nowProvider?: () => number;
  onRefreshDashboard: () => void;
  onSelectLeaderboardPlayer: (entry: LeaderboardEntry) => void;
  onSelectPlayerName: (name: string, platform: Platform, profileSlug?: string | null) => void;
  onLookupUid: (uid: string, platform: Platform) => void;
  onOpenRecent: (entry: RecentQueryEntry) => void;
  onGoLeaderboard: () => void;
  onGoLobbies: () => void;
  onGoRotation: () => void;
  onGoSettings: () => void;
  onOpenImport: () => void;
}

type DashboardTab = 'leaderboard' | 'lobbies' | 'recent';

function formatCountdown(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

function formatTierZh(tier: string): string {
  const lower = tier.trim().toLowerCase();
  if (lower.includes('predator')) return 'Apex 猎杀者';
  if (lower.includes('master')) return '大师';
  return tier;
}

function rankColor(rank: number): string {
  if (rank === 1) return '#fde047';
  if (rank === 2) return '#e2e8f0';
  if (rank === 3) return '#fdba74';
  return 'var(--text-muted)';
}

function resolveHeatColor(heat: number): string {
  if (heat >= 4) return '#fca5a5';
  if (heat === 3) return 'var(--warn-amber)';
  if (heat === 2) return 'var(--info-blue)';
  return 'var(--text-muted)';
}

export function DashboardView({
  apiKeyStatus,
  predatorCap,
  rotations,
  topLeaderboard,
  liveLobbies,
  recentQueries,
  loadingDash,
  nowProvider = Date.now,
  onRefreshDashboard,
  onSelectLeaderboardPlayer,
  onSelectPlayerName,
  onLookupUid,
  onOpenRecent,
  onGoLeaderboard,
  onGoLobbies,
  onGoRotation,
  onGoSettings,
  onOpenImport,
}: DashboardViewProps) {
  const [nowMs, setNowMs] = useState(() => nowProvider());
  const [activeSubTab, setActiveSubTab] = useState<DashboardTab>('leaderboard');

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(nowProvider()), 1000);
    return () => window.clearInterval(id);
  }, [nowProvider]);

  const rankedMap = rotations.find((r) => r.mode === 'br_ranked') ?? null;
  const pubsMap = rotations.find((r) => r.mode === 'br_pubs') ?? null;
  const top10 = topLeaderboard?.entries.slice(0, 10) ?? [];

  const hotLobbies = useMemo(() => {
    const list = liveLobbies?.lobbies ?? [];
    return [...list]
      .sort((a, b) => {
        if (b.difficulty_heat !== a.difficulty_heat) return b.difficulty_heat - a.difficulty_heat;
        if (b.confirmed_stacks !== a.confirmed_stacks) return b.confirmed_stacks - a.confirmed_stacks;
        return b.pred_density - a.pred_density;
      })
      .slice(0, 4);
  }, [liveLobbies]);

  function renderMapCard(label: string, accent: string, snap: MapRotationSnapshot | null) {
    const startMs = snap?.start_utc ? Date.parse(snap.start_utc) : Number.NaN;
    const endMs = snap?.end_utc ? Date.parse(snap.end_utc) : Number.NaN;
    const hasEnd = Number.isFinite(endMs);
    const hasWindow = Number.isFinite(startMs) && hasEnd && endMs > startMs;
    const rem = hasEnd ? endMs - nowMs : null;
    const expired = snap?.status === 'expired' || (rem !== null && rem <= 0);
    const elapsedPct =
      hasWindow && !expired
        ? Math.min(100, Math.max(0, ((nowMs - startMs) / (endMs - startMs)) * 100))
        : null;

    const mapTitle = snap?.current_map
      ? formatMapName(snap.current_map)
      : loadingDash
        ? '读取中…'
        : '暂未获取';

    return (
      <article className="map-card-v3" aria-label={label}>
        <div className="map-card-media">
          <SafeImage
            src={snap?.asset_url}
            alt={mapTitle}
            className="map-card-img"
            fallback={<div className="map-card-fallback" />}
          />
          <div className="map-card-overlay-top">
            <span className="map-mode-pill" style={{ color: accent }}>
              {label}
            </span>
            <button type="button" className="map-action-pill" onClick={onGoRotation}>
              全部地图 →
            </button>
          </div>
        </div>

        <div className="map-card-body">
          <div>
            <div className="map-card-name" title={mapTitle}>
              {mapTitle}
            </div>
            <div
              className="map-card-countdown num-display"
              style={{ color: expired ? 'var(--warn-amber)' : accent, marginTop: 6 }}
            >
              {!hasEnd ? '—' : expired ? '等待更新' : formatCountdown(rem ?? 0)}
            </div>
            {elapsedPct !== null && (
              <div className="coverage-bar-track" aria-hidden="true">
                <div
                  className="coverage-bar-fill"
                  style={{ width: `${elapsedPct}%`, background: accent }}
                />
              </div>
            )}
          </div>

          <div className="map-card-footer">
            <span>
              下张：
              <strong style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                {snap?.next_map ? formatMapName(snap.next_map) : '—'}
              </strong>
            </span>
            {elapsedPct !== null && <span className="num-display">{Math.round(elapsedPct)}%</span>}
          </div>
        </div>
      </article>
    );
  }

  function renderLobbyTeammateRow(member: LobbyMember, lobbyPlatform: Platform) {
    return (
      <button
        key={`${member.name}-${member.profile_slug ?? member.rp}`}
        type="button"
        className="teammate-row"
        onClick={() => onSelectPlayerName(member.name, lobbyPlatform, member.profile_slug)}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            minWidth: 0,
            flex: '1 1 auto',
          }}
        >
          <LegendAvatar legend={member.legend} size={28} />
          <div
            style={{
              display: 'flex',
              alignItems: 'baseline',
              gap: 7,
              minWidth: 0,
              flex: '1 1 auto',
            }}
          >
            {member.ladder_pos !== null && (
              <span
                className="num-display"
                style={{ fontSize: 12, color: 'var(--pred-gold)', flexShrink: 0 }}
              >
                #{member.ladder_pos}
              </span>
            )}
            <span
              style={{
                fontWeight: 500,
                fontSize: 13.5,
                color: 'var(--text-primary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={member.name}
            >
              {member.name}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexShrink: 0 }}>
          <span style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
            {formatLegendName(member.legend)}
          </span>
          <span
            className="num-display"
            style={{
              fontSize: 13.5,
              color: 'var(--text-secondary)',
              minWidth: 74,
              textAlign: 'right',
            }}
          >
            {formatThousands(member.rp)} RP
          </span>
        </div>
      </button>
    );
  }

  return (
    <div className="page-stack">
      {apiKeyStatus && !apiKeyStatus.configured && (
        <div className="banner banner-warn">
          <div>
            <strong>尚未配置本机 ALS API Key</strong>
            <p className="hint-text">
              在“设置”中填入个人 API Key（仅保存在本机应用目录，永不上传）即可启用 EA ID 直查、全英雄立绘与高清地图轮换。
            </p>
          </div>
          <button type="button" className="btn btn-sm btn-primary" onClick={onGoSettings}>
            前往配置 Key
          </button>
        </div>
      )}

      {/* Row 1: Calm Matte Predator Cap (4.5fr) + Unobstructed Panoramic Maps (7.5fr) */}
      <div className="dash-bento">
        <section className="card pred-cap-card" aria-label="PC 猎杀者实时门槛">
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 7,
                  fontSize: 12,
                  fontWeight: 500,
                  letterSpacing: '0.02em',
                  color: '#fca5a5',
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: 'var(--accent-primary)',
                    flexShrink: 0,
                  }}
                />
                S31 · PC 猎杀线
              </span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={onRefreshDashboard}
                disabled={loadingDash}
              >
                {loadingDash ? '同步中…' : '刷新总览'}
              </button>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 16,
                marginTop: 14,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div className="pred-cap-rp num-display">
                  {predatorCap
                    ? `${formatThousands(predatorCap.pc.cutoff_rp)} RP`
                    : loadingDash
                      ? '读取中…'
                      : '未获取'}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 6 }}>
                  {predatorCap
                    ? `第 #${predatorCap.pc.found_rank} 名门槛 · 大师与猎杀 ${formatThousands(predatorCap.pc.total_masters_and_preds)} 人`
                    : '实时同步官方 /predator 接口'}
                </div>
              </div>
              <RankEmblem rank="Apex 猎杀者" size={50} />
            </div>
          </div>

          {predatorCap && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                borderTop: '1px solid var(--border-subtle)',
                paddingTop: 12,
              }}
            >
              <div style={{ paddingRight: 10 }}>
                <div className="hint-text">PS4 / PS5</div>
                <div
                  className="num-display"
                  style={{ fontSize: 15, marginTop: 3, color: 'var(--text-primary)' }}
                >
                  {formatThousands(predatorCap.ps4.cutoff_rp)}
                </div>
              </div>
              <div
                style={{
                  paddingLeft: 12,
                  paddingRight: 10,
                  borderLeft: '1px solid var(--border-subtle)',
                }}
              >
                <div className="hint-text">Xbox</div>
                <div
                  className="num-display"
                  style={{ fontSize: 15, marginTop: 3, color: 'var(--text-primary)' }}
                >
                  {formatThousands(predatorCap.x1.cutoff_rp)}
                </div>
              </div>
              <div style={{ paddingLeft: 12, borderLeft: '1px solid var(--border-subtle)' }}>
                <div className="hint-text">Switch</div>
                <div
                  className="num-display"
                  style={{ fontSize: 15, marginTop: 3, color: 'var(--text-primary)' }}
                >
                  {formatThousands(predatorCap.switch.cutoff_rp)}
                </div>
              </div>
            </div>
          )}

          <div
            className="row-actions"
            style={{
              justifyContent: 'space-between',
              paddingTop: 4,
            }}
          >
            {predatorCap?.pc.gatekeeper_uid ? (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => onLookupUid(predatorCap.pc.gatekeeper_uid!, 'PC')}
              >
                查 PC #750 守门员
              </button>
            ) : (
              <button type="button" className="btn btn-sm btn-primary" onClick={onGoLeaderboard}>
                查看 PC 猎杀榜
              </button>
            )}
            <span className="hint-text">四端实时猎杀线</span>
          </div>
        </section>

        <div className="dash-maps-grid">
          {renderMapCard('BR 排位地图', '#e5484d', rankedMap)}
          {renderMapCard('BR 匹配地图', '#2dd4bf', pubsMap)}
        </div>
      </div>

      {/* Row 2: Calm Editorial Underline-Tab Workspace */}
      <section className="card" aria-label="实时战绩与车队速览">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            flexWrap: 'wrap',
            borderBottom: '1px solid var(--border-subtle)',
            marginBottom: 16,
          }}
        >
          <div
            className="dash-tabs"
            role="tablist"
            aria-label="总览视图切换"
            style={{ borderBottom: 'none', marginBottom: -1 }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'leaderboard'}
              className={`dash-tab ${activeSubTab === 'leaderboard' ? 'active' : ''}`}
              onClick={() => setActiveSubTab('leaderboard')}
            >
              PC 实时猎杀榜 Top 10
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'lobbies'}
              className={`dash-tab ${activeSubTab === 'lobbies' ? 'active' : ''}`}
              onClick={() => setActiveSubTab('lobbies')}
            >
              <span>实时开黑车队</span>
              {liveLobbies && (
                <span
                  className="tabular"
                  style={{
                    fontSize: 12,
                    fontWeight: 500,
                    color: 'var(--rp-pos)',
                  }}
                >
                  {liveLobbies.active_lobbies} 局
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'recent'}
              className={`dash-tab ${activeSubTab === 'recent' ? 'active' : ''}`}
              onClick={() => setActiveSubTab('recent')}
            >
              <span>最近查询</span>
              {recentQueries.length > 0 && (
                <span
                  className="tabular"
                  style={{
                    fontSize: 12,
                    fontWeight: 500,
                    color: 'var(--text-muted)',
                  }}
                >
                  {recentQueries.length}
                </span>
              )}
            </button>
          </div>

          <div className="row-actions" style={{ paddingBottom: 8 }}>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onOpenImport}>
              粘贴补录个人排位
            </button>
            {activeSubTab === 'lobbies' ? (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ color: 'var(--text-primary)' }}
                onClick={onGoLobbies}
              >
                查看全部实时车队 →
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ color: 'var(--text-primary)' }}
                onClick={onGoLeaderboard}
              >
                查看完整 750 强 →
              </button>
            )}
          </div>
        </div>

        {/* Tab 1: PC Top 10 Predator Leaderboard */}
        {activeSubTab === 'leaderboard' &&
          (top10.length === 0 ? (
            <p className="hint-text">
              {loadingDash
                ? '正在拉取实时 PC 猎杀排行榜…'
                : '暂未拉取到榜单数据，可点击上方“刷新总览”重试。'}
            </p>
          ) : (
            <div className="table-wrap">
              <table className="match-table">
                <thead>
                  <tr>
                    <th style={{ width: 60 }}>排名</th>
                    <th>玩家（点击直查）</th>
                    <th className="col-secondary">英雄 / 组队</th>
                    <th className="num-col">当前 RP</th>
                    <th className="num-col">24h 变化</th>
                    <th className="col-secondary">实时状态</th>
                  </tr>
                </thead>
                <tbody>
                  {top10.map((entry) => {
                    const partyLabel = entry.party ? translateParty(entry.party) : '';
                    const presenceLabel = translatePresenceText(entry.presence);
                    const hasLiveSquad =
                      entry.live_squad_size !== null &&
                      entry.live_squad_size !== undefined &&
                      entry.live_squad_size >= 2;

                    return (
                      <tr
                        key={`${entry.rank}-${entry.profile_slug}`}
                        tabIndex={0}
                        onClick={() => onSelectLeaderboardPlayer(entry)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectLeaderboardPlayer(entry);
                          }
                        }}
                      >
                        <td>
                          <span
                            className="num-display"
                            style={{
                              fontSize: 13.5,
                              color: rankColor(entry.rank),
                            }}
                          >
                            #{entry.rank}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="lb-player-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectLeaderboardPlayer(entry);
                            }}
                          >
                            <SafeImage
                              src={entry.avatar_url}
                              alt=""
                              className="lb-avatar"
                              fallback={<LegendAvatar legend={entry.legend} size={34} />}
                            />
                            <div style={{ minWidth: 0 }}>
                              <div
                                className="lb-player-name"
                                style={{ fontWeight: 600, fontSize: 13.5 }}
                              >
                                {entry.display_name}
                              </div>
                              <div className="hint-text">
                                {entry.last_match_delta !== null
                                  ? `上局 ${formatSignedRp(entry.last_match_delta)} RP`
                                  : formatTierZh(entry.tier)}
                              </div>
                            </div>
                          </button>
                        </td>
                        <td className="col-secondary">
                          <span style={{ color: 'var(--text-primary)' }}>
                            {formatLegendName(entry.legend)}
                          </span>
                          {partyLabel && partyLabel !== '未记录' && (
                            <span style={{ color: 'var(--text-muted)', marginLeft: 6, fontSize: 12 }}>
                              · {partyLabel}
                            </span>
                          )}
                        </td>
                        <td className="num-col num-display" style={{ fontSize: 15 }}>
                          {formatThousands(entry.rp)}
                        </td>
                        <td className="num-col">
                          {entry.delta_24h !== null ? (
                            <span
                              className={`rp-delta-pill num-display ${
                                entry.delta_24h >= 0 ? 'pos' : 'neg'
                              }`}
                            >
                              {formatSignedRp(entry.delta_24h)}
                            </span>
                          ) : (
                            <span className="hint-text">—</span>
                          )}
                        </td>
                        <td className="col-secondary">
                          <div
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 8,
                              flexWrap: 'wrap',
                              fontSize: 12,
                            }}
                          >
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              <span
                                className={`dot ${
                                  entry.presence_state === 'in_match'
                                    ? 'dot-ok'
                                    : entry.presence_state === 'in_lobby'
                                      ? 'dot-partial'
                                      : 'dot-muted'
                                }`}
                              />
                              <span style={{ color: 'var(--text-secondary)' }}>
                                {presenceLabel}
                              </span>
                            </span>
                            {hasLiveSquad && (
                              <span
                                className="tabular"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  fontSize: 11.5,
                                  fontWeight: 500,
                                  color: 'var(--rp-pos)',
                                  background: 'rgba(45, 212, 191, 0.1)',
                                  padding: '1px 7px',
                                  borderRadius: 5,
                                }}
                              >
                                车队中 · {entry.live_squad_size}人
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}

        {/* Tab 2: Live Predator Lobbies & Squads (Top 4 Hottest) */}
        {activeSubTab === 'lobbies' &&
          (hotLobbies.length === 0 ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <p className="hint-text">
                {loadingDash
                  ? '正在同步实时猎杀对局与组队车队…'
                  : '当前暂未同步到进行中的猎杀对局，可进入车队专页查看全部平台。'}
              </p>
              <button type="button" className="btn btn-sm" onClick={onGoLobbies}>
                进入实时车队页
              </button>
            </div>
          ) : (
            <div className="lobby-grid" aria-label="热门实时猎杀车队">
              {hotLobbies.map((lobby) => {
                const heat = resolveLobbyHeat(lobby.difficulty_heat);
                const heatColor = resolveHeatColor(lobby.difficulty_heat);
                const { squads, solos } = groupLobbyMembers(lobby.members);
                const lobbyPlatform = liveLobbies?.platform ?? 'PC';
                const modeLabel = translateGameMode(lobby.game_mode);

                return (
                  <article key={lobby.key} className="lobby-card">
                    <div className="lobby-card-header">
                      <div style={{ minWidth: 0 }}>
                        <strong
                          style={{
                            fontSize: 15,
                            fontWeight: 600,
                            color: 'var(--text-primary)',
                            letterSpacing: '-0.01em',
                          }}
                        >
                          {formatMapName(lobby.map_name)}
                        </strong>
                        <div
                          className="hint-text tabular"
                          style={{
                            marginTop: 4,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            flexWrap: 'wrap',
                          }}
                        >
                          {modeLabel && modeLabel !== '未记录' && <span>{modeLabel}</span>}
                          <span>已进行 {formatDurationMmSs(lobby.match_sec)}</span>
                          {lobby.squads_left !== null && (
                            <span style={{ color: 'var(--rp-pos)' }}>
                              剩余 {lobby.squads_left} 队
                            </span>
                          )}
                          <span>{lobby.pred_density} 名猎杀</span>
                        </div>
                      </div>

                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 500,
                          color: heatColor,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {heat.label}
                      </span>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      {squads.slice(0, 3).map((sq, idx) => (
                        <div
                          key={sq.group}
                          style={{
                            paddingTop: idx === 0 ? 0 : 12,
                            borderTop: idx === 0 ? 'none' : '1px solid var(--border-subtle)',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              marginBottom: 6,
                              fontSize: 12,
                              fontWeight: 500,
                              color: 'var(--rp-pos)',
                            }}
                          >
                            <span>
                              车队 #{sq.group}（{sq.members.length} 人同队）
                            </span>
                          </div>
                          <div className="teammate-list">
                            {sq.members.map((m) => renderLobbyTeammateRow(m, lobbyPlatform))}
                          </div>
                        </div>
                      ))}

                      {squads.length === 0 && solos.length > 0 && (
                        <div>
                          <div
                            style={{
                              marginBottom: 6,
                              fontSize: 12,
                              fontWeight: 500,
                              color: 'var(--text-muted)',
                            }}
                          >
                            同局单排 / 未识别组队（{solos.length} 人）
                          </div>
                          <div className="teammate-list">
                            {solos.slice(0, 6).map((m) => renderLobbyTeammateRow(m, lobbyPlatform))}
                          </div>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          ))}

        {/* Tab 3: Recent Queries */}
        {activeSubTab === 'recent' &&
          (recentQueries.length === 0 ? (
            <p className="hint-text">
              暂无最近查询记录。可在顶部搜索框输入 EA ID / UID，或在猎杀榜中点击任意玩家直查。
            </p>
          ) : (
            <div className="teammate-list" aria-label="最近查询玩家">
              {recentQueries.slice(0, 12).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="teammate-row"
                  onClick={() => onOpenRecent(item)}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 11,
                      minWidth: 0,
                      flex: '1 1 auto',
                    }}
                  >
                    <SafeImage
                      src={item.avatar_url}
                      alt=""
                      className="lb-avatar"
                      style={{ width: 32, height: 32 }}
                      fallback={<RankEmblem rank={item.rank} size={30} />}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontWeight: 500,
                          fontSize: 13.5,
                          color: 'var(--text-primary)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {item.display_name}
                      </div>
                      <div className="hint-text">
                        {item.platform} · {item.rank ?? '段位未知'}
                      </div>
                    </div>
                  </div>
                  <span
                    className="num-display"
                    style={{
                      fontSize: 13.5,
                      color: 'var(--text-secondary)',
                      flexShrink: 0,
                    }}
                  >
                    {item.current_rp !== null ? `${formatThousands(item.current_rp)} RP` : '—'}
                  </span>
                </button>
              ))}
            </div>
          ))}
      </section>
    </div>
  );
}
