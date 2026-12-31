import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';

import type { ApexDeskApi } from '../../api/client';
import {
  formatDurationMmSs,
  formatLocalTimeShort,
  formatMapName,
  formatThousands,
  translateGameMode,
} from '../../api/legends';
import type { AppError, LiveLobbiesSnapshot, Platform } from '../../api/types';
import { LobbyMemberRow } from './LobbyMemberRow';
import {
  compareLobbiesByIntensity,
  groupLobbyMembers,
  memberMatchesQuery,
  resolveHeatColor,
  resolveLobbyHeat,
  type GroupedLiveLobby,
} from './lobbyUtils';

export { groupLobbyMembers, resolveLobbyHeat, type GroupedLobbyMembers } from './lobbyUtils';

export interface LobbiesViewProps {
  api: ApexDeskApi;
  onSelectPlayerName: (name: string, platform: Platform, profileSlug?: string | null) => void;
  onOpenExternal: () => void;
}

export const LobbiesView = memo(function LobbiesView({
  api,
  onSelectPlayerName,
  onOpenExternal,
}: LobbiesViewProps) {
  const [platform, setPlatform] = useState<Platform>('PC');
  const [filterText, setFilterText] = useState('');
  const [onlyStacks, setOnlyStacks] = useState(false);
  const [data, setData] = useState<LiveLobbiesSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const deferredFilterText = useDeferredValue(filterText);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      loadSeqRef.current += 1;
    };
  }, []);

  const loadLobbies = useCallback(
    async (plat: Platform, refresh: boolean) => {
      if (typeof api.getLiveLobbies !== 'function') return;
      const seq = ++loadSeqRef.current;
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await api.getLiveLobbies(plat, refresh);
        if (loadSeqRef.current !== seq) return;
        setData(res);
      } catch (e) {
        if (loadSeqRef.current !== seq) return;
        setErrorMsg((e as AppError).message || '暂时无法拉取实时猎杀对局与车队信息。');
      } finally {
        if (loadSeqRef.current === seq) {
          setLoading(false);
        }
      }
    },
    [api],
  );

  useEffect(() => {
    void loadLobbies(platform, false);
  }, [platform, loadLobbies]);

  const activePlatform = data?.platform ?? platform;
  const lobbies = useMemo(() => data?.lobbies ?? [], [data]);

  const groupedLobbies = useMemo<GroupedLiveLobby[]>(
    () =>
      lobbies.map((lobby) => ({
        lobby,
        grouped: groupLobbyMembers(lobby.members),
      })),
    [lobbies],
  );

  const sortedGroupedLobbies = useMemo(
    () => [...groupedLobbies].sort((a, b) => compareLobbiesByIntensity(a.lobby, b.lobby)),
    [groupedLobbies],
  );

  const totalConfirmedStacks = useMemo(
    () =>
      groupedLobbies.reduce(
        (acc, { lobby, grouped }) => acc + Math.max(lobby.confirmed_stacks, grouped.squads.length),
        0,
      ),
    [groupedLobbies],
  );

  const deferredQuery = deferredFilterText.trim().toLowerCase();

  const visibleLobbies = useMemo(() => {
    return sortedGroupedLobbies.filter(({ lobby, grouped }) => {
      if (onlyStacks && grouped.squads.length === 0 && lobby.confirmed_stacks === 0) {
        return false;
      }
      if (!deferredQuery) return true;
      const mapMatch =
        lobby.map_name.toLowerCase().includes(deferredQuery) ||
        formatMapName(lobby.map_name).toLowerCase().includes(deferredQuery);
      if (mapMatch) return true;
      return lobby.members.some((m) => memberMatchesQuery(m, deferredQuery));
    });
  }, [sortedGroupedLobbies, onlyStacks, deferredQuery]);

  function renderLobbyCard({ lobby, grouped }: GroupedLiveLobby) {
    const heat = resolveLobbyHeat(lobby.difficulty_heat);
    const heatColor = resolveHeatColor(lobby.difficulty_heat);
    const { squads, solos } = grouped;
    const modeLabel = translateGameMode(lobby.game_mode);

    return (
      <article
        key={lobby.key}
        className="lobby-card"
        aria-label={`${formatMapName(lobby.map_name)} 实时对局`}
      >
        <div className="lobby-card-header">
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h3
                style={{
                  margin: 0,
                  fontSize: 15.5,
                  fontWeight: 600,
                  letterSpacing: '-0.01em',
                  color: 'var(--text-primary)',
                }}
              >
                {formatMapName(lobby.map_name)}
              </h3>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 500,
                  color: heatColor,
                }}
              >
                {heat.label}
              </span>
            </div>

            <div
              className="hint-text tabular"
              style={{
                marginTop: 5,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              {modeLabel && modeLabel !== '未记录' && <span>{modeLabel}</span>}
              <span>已进行 {formatDurationMmSs(lobby.match_sec)}</span>
              {lobby.squads_left !== null && (
                <span style={{ color: 'var(--rp-pos)' }}>剩余 {lobby.squads_left} 队</span>
              )}
              <span>{lobby.pred_density} 名猎杀</span>
              {lobby.avg_ladder_pos !== null && (
                <span>均排 #{Math.round(lobby.avg_ladder_pos)}</span>
              )}
            </div>
          </div>

          {squads.length > 0 && (
            <span
              className="tabular"
              style={{
                fontSize: 12,
                fontWeight: 500,
                color: 'var(--text-secondary)',
                whiteSpace: 'nowrap',
              }}
            >
              {squads.length} 支同队车队
            </span>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {squads.map((sq, idx) => (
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
                  gap: 8,
                  marginBottom: 6,
                }}
              >
                <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--rp-pos)' }}>
                  车队 #{sq.group}（{sq.members.length} 人同队）
                </span>
                {idx === 0 && (
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    点击成员直查档案
                  </span>
                )}
              </div>
              <div className="teammate-list">
                {sq.members.map((m) => (
                  <LobbyMemberRow
                    key={`${m.name}-${m.profile_slug ?? m.rp}`}
                    member={m}
                    platform={activePlatform}
                    isMatched={Boolean(deferredQuery && memberMatchesQuery(m, deferredQuery))}
                    onSelect={onSelectPlayerName}
                  />
                ))}
              </div>
            </div>
          ))}

          {solos.length > 0 && (
            <div
              style={{
                paddingTop: squads.length === 0 ? 0 : 12,
                borderTop: squads.length === 0 ? 'none' : '1px solid var(--border-subtle)',
              }}
            >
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
                {solos.map((m) => (
                  <LobbyMemberRow
                    key={`${m.name}-${m.profile_slug ?? m.rp}`}
                    member={m}
                    platform={activePlatform}
                    isMatched={Boolean(deferredQuery && memberMatchesQuery(m, deferredQuery))}
                    onSelect={onSelectPlayerName}
                  />
                ))}
              </div>
            </div>
          )}

          {squads.length === 0 && solos.length === 0 && (
            <p className="hint-text">当前对局暂未返回详细玩家名单。</p>
          )}
        </div>
      </article>
    );
  }

  return (
    <div className="page-stack">
      {/* Unified Editorial Header, Hairline KPI Strip & Filters */}
      <section className="card" aria-label="实时对局车队总览">
        <div className="card-header" style={{ marginBottom: 16 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, letterSpacing: '-0.015em' }}>
                实时猎杀对局与组队车队
              </h2>
              {data?.generated_at && (
                <span className="hint-text tabular">
                  更新于 {formatLocalTimeShort(data.generated_at)}
                </span>
              )}
            </div>
            <p className="hint-text" style={{ marginTop: 4 }}>
              按同局组队聚类实时呈现猎杀车队与队友关系；点击任意玩家即可直达个人排位档案。
            </p>
          </div>

          <div className="row-actions">
            <div className="mode-switch" role="group" aria-label="实时对局平台">
              {(['PC', 'PS4', 'X1'] as Platform[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  className={platform === p ? 'active' : ''}
                  onClick={() => setPlatform(p)}
                >
                  {p === 'PS4' ? 'PlayStation' : p === 'X1' ? 'Xbox' : 'PC'}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void loadLobbies(platform, true)}
              disabled={loading}
            >
              {loading ? '同步中…' : '刷新对局'}
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onOpenExternal}>
              打开原站
            </button>
          </div>
        </div>

        {/* Unified 3-cell hairline KPI strip */}
        <div className="kpi-strip cols-3" style={{ marginBottom: 16 }}>
          <div className="kpi-cell">
            <div className="kpi-label">进行中猎杀对局</div>
            <div className="kpi-value num-display">
              {data ? formatThousands(data.active_lobbies) : loading ? '…' : '0'}
            </div>
          </div>
          <div className="kpi-cell">
            <div className="kpi-label">对局中猎杀玩家</div>
            <div className="kpi-value num-display" style={{ color: 'var(--accent-primary)' }}>
              {data ? formatThousands(data.preds_in_match) : loading ? '…' : '0'}
            </div>
          </div>
          <div className="kpi-cell">
            <div className="kpi-label">已确认开黑车队</div>
            <div className="kpi-value num-display" style={{ color: 'var(--rp-pos)' }}>
              {data ? formatThousands(totalConfirmedStacks) : loading ? '…' : '0'}
            </div>
          </div>
        </div>

        <div className="row-actions" style={{ justifyContent: 'space-between' }}>
          <div className="row-actions" style={{ flex: '1 1 320px', minWidth: 0 }}>
            <input
              type="text"
              className="text-input"
              style={{ maxWidth: 340 }}
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="按玩家昵称、英雄或地图筛选实时对局…"
              aria-label="筛选实时对局"
            />
            <button
              type="button"
              className="btn btn-sm"
              style={
                onlyStacks
                  ? {
                      borderColor: 'var(--rp-pos-border)',
                      background: 'var(--rp-pos-soft)',
                      color: 'var(--rp-pos)',
                    }
                  : undefined
              }
              onClick={() => setOnlyStacks((v) => !v)}
              aria-pressed={onlyStacks}
            >
              <span
                className={`dot ${onlyStacks ? 'dot-ok' : 'dot-muted'}`}
                aria-hidden="true"
              />
              仅看确认车队
            </button>
          </div>

          <span className="hint-text tabular">
            展示 {visibleLobbies.length} / {lobbies.length} 场对局
          </span>
        </div>
      </section>

      {errorMsg && <div className="banner banner-error">{errorMsg}</div>}

      {loading && lobbies.length === 0 ? (
        <div className="card">
          <p className="hint-text">正在拉取 {platform} 平台实时猎杀对局与组队信息…</p>
        </div>
      ) : visibleLobbies.length === 0 ? (
        <div className="card">
          <p className="hint-text">
            {deferredQuery || onlyStacks
              ? '当前筛选条件下没有匹配的进行中对局，可清空关键词或取消筛选查看全部。'
              : '当前暂未检测到进行中的猎杀对局，可稍后点击“刷新对局”重新同步。'}
          </p>
        </div>
      ) : (
        <div className="lobby-grid" aria-label="进行中猎杀对局列表">
          {visibleLobbies.map(renderLobbyCard)}
        </div>
      )}
    </div>
  );
});
