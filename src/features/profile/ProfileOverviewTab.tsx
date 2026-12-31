import { memo, useMemo, useState } from 'react';

import {
  formatDurationMmSs,
  formatLegendName,
  formatLocalDateTime,
  formatMapName,
  formatObservedTimeLocal,
  formatSignedRp,
  formatThousands,
  translateGameMode,
  translateParty,
  translateTrackerLabel,
} from '../../api/legends';
import type {
  LobbyMember,
  ObservedTeammate,
  OpenSourceTarget,
  Platform,
  RankedCard,
  ShareWindowMode,
  Snapshot,
  WindowMetrics,
} from '../../api/types';
import { LegendAvatar } from '../../components/LegendAvatar';
import { RpTimeline } from '../../components/RpTimeline';
import { SafeImage } from '../../components/SafeImage';
import { PartyBreakdownSection } from './PartyBreakdownSection';
import {
  formatHeatValue,
  hasCareerTotalsData,
  hasRankedOverviewData,
  NUMERIC_PROFILE_KEY_RE,
  teammatesCellLabel,
  type NormalizedPartyItem,
} from './profileUtils';

export interface ProfileOverviewTabProps {
  snapshot: Snapshot;
  windowMode: ShareWindowMode;
  metrics: WindowMetrics;
  allCardsCount: number;
  visibleCards: RankedCard[];
  normalizedParty: NormalizedPartyItem[];
  totalPartyGames: number;
  onWindowModeChange: (mode: ShareWindowMode) => void;
  onSelectCard: (card: RankedCard) => void;
  onSelectTeammate: (name: string, platform: Platform, profileSlug?: string | null) => void;
  onOpenImport: () => void;
  onOpenExternal: (
    target: OpenSourceTarget,
    identifier: string | null,
    platformOverride?: Platform,
  ) => void;
}

export const ProfileOverviewTab = memo(function ProfileOverviewTab({
  snapshot,
  windowMode,
  metrics,
  allCardsCount,
  visibleCards,
  normalizedParty,
  totalPartyGames,
  onWindowModeChange,
  onSelectCard,
  onSelectTeammate,
  onOpenImport,
  onOpenExternal,
}: ProfileOverviewTabProps) {
  const [showOtherPreds, setShowOtherPreds] = useState(false);
  const [prevProfileKey, setPrevProfileKey] = useState(snapshot.player.profile_key);

  if (prevProfileKey !== snapshot.player.profile_key) {
    setPrevProfileKey(snapshot.player.profile_key);
    setShowOtherPreds(false);
  }

  const trackers = snapshot.equipped_trackers ?? [];
  const liveSquad = snapshot.live_squad ?? null;
  const observedTeammates = snapshot.observed_teammates ?? [];
  const rankedOverview = snapshot.ranked_overview ?? null;
  const career = snapshot.career_totals ?? null;

  const hasCareerNumbers = hasCareerTotalsData(career);
  const hasRankedOverview = hasRankedOverviewData(rankedOverview);
  const hasNumericProfileKey = NUMERIC_PROFILE_KEY_RE.test(snapshot.player.profile_key);
  const isApexRanked = snapshot.player.source === 'apex_ranked';

  const { maxCardDamage, windowPosCount, windowNegCount } = useMemo(() => {
    let maxDmg = 1;
    let pos = 0;
    let neg = 0;
    for (const c of visibleCards) {
      if (c.damage !== null && c.damage > maxDmg) maxDmg = c.damage;
      if (c.rp_delta > 0) pos += 1;
      else if (c.rp_delta < 0) neg += 1;
    }
    return { maxCardDamage: maxDmg, windowPosCount: pos, windowNegCount: neg };
  }, [visibleCards]);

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

  return (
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
                <span className="hint-text tabular" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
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
              <PartyBreakdownSection normalizedParty={normalizedParty} />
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
                    <div className="kpi-value tabular num-display">{career.kd ?? '未记录'}</div>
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
                {allCardsCount > 5 && (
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
                      全部可见 ({allCardsCount})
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
                          <td className="col-secondary" style={{ color: 'var(--text-secondary)' }}>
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
                          <td className="num-col tabular num-display" style={{ fontWeight: 600 }}>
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
                    <h3 style={{ margin: '0 0 4px', fontSize: 15 }}>当前赛段没有已记录的排位</h3>
                    <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: 13 }}>
                      {snapshot.history.reason}
                    </p>
                  </div>
                  <button type="button" className="btn btn-sm btn-primary" onClick={onOpenImport}>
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
                          ? onOpenExternal(
                              'als_match_history',
                              snapshot.player.profile_key,
                              snapshot.player.platform,
                            )
                          : onOpenExternal(
                              'als_profile_name',
                              snapshot.player.display_name,
                              snapshot.player.platform,
                            )
                      }
                    >
                      打开原站 Match history
                    </button>
                    <button type="button" className="btn btn-sm btn-primary" onClick={onOpenImport}>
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
  );
});
