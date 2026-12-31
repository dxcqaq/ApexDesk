import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { ApexDeskApi } from '../../api/client';
import {
  formatDurationMmSs,
  formatLegendName,
  formatLocalTimeShort,
  formatMapName,
  formatThousands,
  translateGameMode,
} from '../../api/legends';
import type {
  AppError,
  LiveLobbiesSnapshot,
  LiveLobby,
  LobbyMember,
  Platform,
} from '../../api/types';
import { LegendAvatar } from '../../components/LegendAvatar';

export interface LobbiesViewProps {
  api: ApexDeskApi;
  onSelectPlayerName: (name: string, platform: Platform, profileSlug?: string | null) => void;
  onOpenExternal: () => void;
}

export interface GroupedLobbyMembers {
  squads: Array<{ group: number; members: LobbyMember[] }>;
  solos: LobbyMember[];
}

export function groupLobbyMembers(members: LobbyMember[]): GroupedLobbyMembers {
  const byGroup = new Map<number, LobbyMember[]>();
  const solos: LobbyMember[] = [];

  for (const m of members) {
    if (m.squad_group !== null && m.squad_group !== undefined) {
      const bucket = byGroup.get(m.squad_group);
      if (bucket) {
        bucket.push(m);
      } else {
        byGroup.set(m.squad_group, [m]);
      }
    } else {
      solos.push(m);
    }
  }

  const sortMembers = (list: LobbyMember[]) =>
    list.sort((a, b) => {
      const posA = a.ladder_pos ?? Number.MAX_SAFE_INTEGER;
      const posB = b.ladder_pos ?? Number.MAX_SAFE_INTEGER;
      if (posA !== posB) return posA - posB;
      return b.rp - a.rp;
    });

  const squads = [...byGroup.entries()]
    .sort(([gA], [gB]) => gA - gB)
    .map(([group, list]) => ({
      group,
      members: sortMembers(list),
    }));

  return {
    squads,
    solos: sortMembers(solos),
  };
}

export function resolveLobbyHeat(heat: number): { label: string } {
  if (heat >= 4) {
    return { label: '极高强度' };
  }
  if (heat === 3) {
    return { label: '高强度' };
  }
  if (heat === 2) {
    return { label: '中强度' };
  }
  return { label: '常规对局' };
}

function resolveHeatColor(heat: number): string {
  if (heat >= 4) return '#fca5a5';
  if (heat === 3) return 'var(--warn-amber)';
  if (heat === 2) return 'var(--info-blue)';
  return 'var(--text-muted)';
}

function memberMatchesQuery(member: LobbyMember, q: string): boolean {
  if (!q) return false;
  return (
    member.name.toLowerCase().includes(q) ||
    (member.legend ?? '').toLowerCase().includes(q) ||
    formatLegendName(member.legend).toLowerCase().includes(q) ||
    (member.ladder_pos !== null && `#${member.ladder_pos}` === q)
  );
}

export function LobbiesView({ api, onSelectPlayerName, onOpenExternal }: LobbiesViewProps) {
  const [platform, setPlatform] = useState<Platform>('PC');
  const [filterText, setFilterText] = useState('');
  const [onlyStacks, setOnlyStacks] = useState(false);
  const [data, setData] = useState<LiveLobbiesSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  const groupedLobbies = useMemo(
    () =>
      lobbies.map((lobby) => ({
        lobby,
        grouped: groupLobbyMembers(lobby.members),
      })),
    [lobbies],
  );

  const totalConfirmedStacks = useMemo(
    () =>
      groupedLobbies.reduce(
        (acc, { lobby, grouped }) => acc + Math.max(lobby.confirmed_stacks, grouped.squads.length),
        0,
      ),
    [groupedLobbies],
  );

  const normalizedQuery = filterText.trim().toLowerCase();

  const visibleLobbies = useMemo(() => {
    const sorted = [...groupedLobbies].sort((a, b) => {
      if (b.lobby.difficulty_heat !== a.lobby.difficulty_heat) {
        return b.lobby.difficulty_heat - a.lobby.difficulty_heat;
      }
      if (b.lobby.confirmed_stacks !== a.lobby.confirmed_stacks) {
        return b.lobby.confirmed_stacks - a.lobby.confirmed_stacks;
      }
      return b.lobby.pred_density - a.lobby.pred_density;
    });

    return sorted.filter(({ lobby, grouped }) => {
      if (onlyStacks && grouped.squads.length === 0 && lobby.confirmed_stacks === 0) {
        return false;
      }
      if (!normalizedQuery) return true;
      const mapMatch =
        lobby.map_name.toLowerCase().includes(normalizedQuery) ||
        formatMapName(lobby.map_name).toLowerCase().includes(normalizedQuery);
      if (mapMatch) return true;
      return lobby.members.some((m) => memberMatchesQuery(m, normalizedQuery));
    });
  }, [groupedLobbies, onlyStacks, normalizedQuery]);

  function renderTeammateRow(member: LobbyMember, targetPlatform: Platform) {
    const isMatched = Boolean(normalizedQuery && memberMatchesQuery(member, normalizedQuery));
    return (
      <button
        key={`${member.name}-${member.profile_slug ?? member.rp}`}
        type="button"
        className={`teammate-row ${isMatched ? 'matched' : ''}`}
        style={isMatched ? { background: 'rgba(56, 189, 248, 0.09)' } : undefined}
        onClick={() => onSelectPlayerName(member.name, targetPlatform, member.profile_slug)}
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
                style={{
                  fontSize: 12,
                  color: 'var(--pred-gold)',
                  flexShrink: 0,
                }}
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
          <span
            style={{
              fontSize: 12,
              color: 'var(--text-muted)',
              whiteSpace: 'nowrap',
            }}
          >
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

  function renderLobbyCard({
    lobby,
    grouped,
  }: {
    lobby: LiveLobby;
    grouped: GroupedLobbyMembers;
  }) {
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
                {sq.members.map((m) => renderTeammateRow(m, activePlatform))}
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
                {solos.map((m) => renderTeammateRow(m, activePlatform))}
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
            <div
              className="kpi-value num-display"
              style={{ color: 'var(--accent-primary)' }}
            >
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
            {normalizedQuery || onlyStacks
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
}
