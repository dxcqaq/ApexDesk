import { useCallback, useEffect, useMemo, useState } from 'react';

import type { ApexDeskApi } from '../../api/client';
import {
  formatLegendName,
  formatLocalTimeShort,
  formatSignedRp,
  formatThousands,
  translateParty,
  translatePresenceText,
} from '../../api/legends';
import type { AppError, LeaderboardEntry, LeaderboardPage, Platform } from '../../api/types';
import { LegendAvatar } from '../../components/LegendAvatar';
import { SafeImage } from '../../components/SafeImage';

export interface LeaderboardViewProps {
  api: ApexDeskApi;
  onSelectPlayer: (entry: LeaderboardEntry) => void;
  onOpenExternal: () => void;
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

function isLiveOrStacked(entry: LeaderboardEntry): boolean {
  return (
    entry.presence_state === 'in_match' ||
    (entry.live_squad_size !== null &&
      entry.live_squad_size !== undefined &&
      entry.live_squad_size >= 2)
  );
}

export function LeaderboardView({
  api,
  onSelectPlayer,
  onOpenExternal,
}: LeaderboardViewProps) {
  const [platform, setPlatform] = useState<Platform>('PC');
  const [page, setPage] = useState<number>(1);
  const [filterText, setFilterText] = useState('');
  const [onlyLiveOrStacked, setOnlyLiveOrStacked] = useState(false);
  const [data, setData] = useState<LeaderboardPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadPage = useCallback(
    async (plat: Platform, pg: number, refresh: boolean) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await api.getLeaderboard(plat, pg, refresh);
        setData(res);
      } catch (e) {
        setErrorMsg((e as AppError).message || '无法加载实时猎杀排行榜。');
      } finally {
        setLoading(false);
      }
    },
    [api],
  );

  useEffect(() => {
    void loadPage(platform, page, false);
  }, [platform, page, loadPage]);

  const entries = data?.entries ?? [];

  const liveOrStackedCount = useMemo(
    () => entries.filter(isLiveOrStacked).length,
    [entries],
  );

  const filtered = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return entries.filter((e) => {
      if (onlyLiveOrStacked && !isLiveOrStacked(e)) {
        return false;
      }
      if (!q) return true;
      return (
        e.display_name.toLowerCase().includes(q) ||
        (e.legend ?? '').toLowerCase().includes(q) ||
        formatLegendName(e.legend).toLowerCase().includes(q) ||
        String(e.rank) === q
      );
    });
  }, [entries, filterText, onlyLiveOrStacked]);

  const showPodium =
    page === 1 && !filterText.trim() && !onlyLiveOrStacked && filtered.length >= 3;
  const podium = showPodium ? filtered.slice(0, 3) : [];
  const tableRows = showPodium ? filtered.slice(3) : filtered;

  return (
    <div className="page-stack">
      {/* Calm Editorial Control Header */}
      <section className="card" style={{ padding: '18px 20px' }}>
        <div className="card-header" style={{ marginBottom: 14 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, letterSpacing: '-0.015em' }}>
                Apex 猎杀者实时排行榜（Top 750）
              </h2>
              {data?.pred_cap_rp !== null && data?.pred_cap_rp !== undefined && (
                <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  #750 猎杀门槛：
                  <span
                    className="num-display"
                    style={{ color: '#fca5a5', fontSize: 13.5, marginLeft: 3 }}
                  >
                    {formatThousands(data.pred_cap_rp)} RP
                  </span>
                </span>
              )}
            </div>
            <p className="hint-text" style={{ marginTop: 4 }}>
              点击榜单中任意玩家，立即查看实时猎杀档案、在线组队与排位明细。
            </p>
          </div>

          <div className="row-actions">
            <div className="mode-switch" role="group" aria-label="排行榜平台">
              {(['PC', 'PS4', 'X1'] as Platform[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  className={platform === p ? 'active' : ''}
                  onClick={() => {
                    setPlatform(p);
                    setPage(1);
                  }}
                >
                  {p === 'PS4' ? 'PlayStation' : p === 'X1' ? 'Xbox' : 'PC'}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void loadPage(platform, page, true)}
              disabled={loading}
            >
              {loading ? '刷新中…' : '刷新榜单'}
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onOpenExternal}>
              打开原站
            </button>
          </div>
        </div>

        <div className="row-actions" style={{ justifyContent: 'space-between' }}>
          <div className="row-actions" style={{ flex: '1 1 360px', minWidth: 0 }}>
            <input
              type="text"
              className="text-input"
              style={{ maxWidth: 300 }}
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="在当前页按昵称、英雄或名次筛选…"
              aria-label="筛选当前页排行榜"
            />
            <button
              type="button"
              className="btn btn-sm"
              style={
                onlyLiveOrStacked
                  ? {
                      borderColor: 'var(--rp-pos-border)',
                      background: 'var(--rp-pos-soft)',
                      color: 'var(--rp-pos)',
                    }
                  : undefined
              }
              onClick={() => setOnlyLiveOrStacked((v) => !v)}
              aria-pressed={onlyLiveOrStacked}
            >
              <span
                className={`dot ${onlyLiveOrStacked ? 'dot-ok' : 'dot-muted'}`}
                aria-hidden="true"
              />
              <span>仅看车队/游戏中</span>
              {liveOrStackedCount > 0 && (
                <span
                  className="tabular"
                  style={{
                    fontSize: 11.5,
                    color: onlyLiveOrStacked ? 'var(--rp-pos)' : 'var(--text-muted)',
                  }}
                >
                  {liveOrStackedCount}
                </span>
              )}
            </button>
          </div>

          <div className="row-actions">
            <button
              type="button"
              className="btn btn-sm"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              ← 上一页
            </button>
            <span className="hint-text tabular" style={{ padding: '0 4px' }}>
              第 {page} / 15 页 · #{(page - 1) * 50 + 1}–#{page * 50}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={page >= 15 || loading}
              onClick={() => setPage((p) => Math.min(15, p + 1))}
            >
              下一页 →
            </button>
          </div>
        </div>
      </section>

      {errorMsg && <div className="banner banner-error">{errorMsg}</div>}

      {/* Calm Matte Top 3 Podium Cards on Page 1 */}
      {showPodium && (
        <div className="podium-grid" aria-label="猎杀榜前三名">
          {podium.map((entry) => {
            const partyLabel = entry.party ? translateParty(entry.party) : '';
            const presenceLabel = translatePresenceText(entry.presence);
            const hasLiveSquad =
              entry.live_squad_size !== null &&
              entry.live_squad_size !== undefined &&
              entry.live_squad_size >= 2;

            return (
              <button
                key={entry.profile_slug}
                type="button"
                className={`podium-card rank-${entry.rank}`}
                onClick={() => onSelectPlayer(entry)}
              >
                <div
                  className="row-actions"
                  style={{ justifyContent: 'space-between', width: '100%' }}
                >
                  <span
                    className="num-display"
                    style={{
                      fontSize: 13.5,
                      color: rankColor(entry.rank),
                    }}
                  >
                    #{entry.rank}
                    {entry.rank === 1 ? ' 榜首' : ''}
                  </span>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: 12,
                    }}
                  >
                    <span
                      className={`dot ${
                        entry.presence_state === 'in_match'
                          ? 'dot-ok'
                          : entry.presence_state === 'in_lobby'
                            ? 'dot-partial'
                            : 'dot-muted'
                      }`}
                    />
                    <span style={{ color: 'var(--text-secondary)' }}>{presenceLabel}</span>
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
                  <SafeImage
                    src={entry.avatar_url}
                    alt=""
                    className="lb-avatar-lg"
                    fallback={<LegendAvatar legend={entry.legend} size={46} />}
                  />
                  <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                    <div
                      style={{
                        fontSize: 16,
                        fontWeight: 600,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {entry.display_name}
                    </div>
                    <div
                      className="hint-text"
                      style={{
                        marginTop: 3,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        flexWrap: 'wrap',
                      }}
                    >
                      <span>
                        {formatLegendName(entry.legend)}
                        {partyLabel && partyLabel !== '未记录' ? ` · ${partyLabel}` : ''}
                      </span>
                      {hasLiveSquad && (
                        <span
                          className="tabular"
                          style={{
                            fontSize: 11.5,
                            fontWeight: 500,
                            color: 'var(--rp-pos)',
                            background: 'rgba(45, 212, 191, 0.1)',
                            padding: '1px 6px',
                            borderRadius: 5,
                          }}
                        >
                          车队中 · {entry.live_squad_size}人
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div
                  className="row-actions"
                  style={{
                    justifyContent: 'space-between',
                    width: '100%',
                    paddingTop: 11,
                    borderTop: '1px solid var(--border-subtle)',
                  }}
                >
                  <div>
                    <div className="hint-text">当前排位分</div>
                    <div className="num-display" style={{ fontSize: 22, marginTop: 2 }}>
                      {formatThousands(entry.rp)} RP
                    </div>
                  </div>
                  {entry.delta_24h !== null && (
                    <span
                      className={`rp-delta-pill num-display ${
                        entry.delta_24h >= 0 ? 'pos' : 'neg'
                      }`}
                    >
                      24h {formatSignedRp(entry.delta_24h)}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Clean Frameless Hairline Leaderboard Table */}
      <section className="card" aria-label="猎杀排行榜列表">
        <div
          className="row-actions"
          style={{ justifyContent: 'space-between', marginBottom: 12 }}
        >
          <span className="hint-text">
            {data
              ? `来源：${data.source_label} · 更新于 ${formatLocalTimeShort(data.fetched_at_utc)} · 共展示 ${filtered.length} 名玩家`
              : loading
                ? '正在拉取实时猎杀排行榜…'
                : '暂无数据'}
          </span>
        </div>

        {tableRows.length === 0 && !loading ? (
          <p className="hint-text" style={{ padding: '12px 0' }}>
            {filterText.trim() || onlyLiveOrStacked
              ? '当前筛选条件下没有符合的玩家，可清空关键词或关闭“仅看车队/游戏中”。'
              : '暂无排行榜记录。'}
          </p>
        ) : (
          <div className="table-wrap">
            <table className="match-table">
              <thead>
                <tr>
                  <th style={{ width: 60 }}>排名</th>
                  <th>玩家（点击名字直查）</th>
                  <th className="col-secondary">英雄 / 组队</th>
                  <th className="num-col">上局</th>
                  <th className="num-col">当前 RP</th>
                  <th className="num-col">24h 变化</th>
                  <th className="col-secondary">实时状态</th>
                </tr>
              </thead>
              <tbody>
                {tableRows.map((entry) => {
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
                      onClick={() => onSelectPlayer(entry)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectPlayer(entry);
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
                            onSelectPlayer(entry);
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
                            <div className="hint-text">{formatTierZh(entry.tier)}</div>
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
                      <td className="num-col num-display">
                        {entry.last_match_delta !== null ? (
                          <span
                            className={
                              entry.last_match_delta >= 0 ? 'rp-positive' : 'rp-negative'
                            }
                            style={{ fontSize: 13.5 }}
                          >
                            {formatSignedRp(entry.last_match_delta)}
                          </span>
                        ) : (
                          <span className="hint-text">—</span>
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
        )}
      </section>
    </div>
  );
}
