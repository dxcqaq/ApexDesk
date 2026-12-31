import { memo, useMemo } from 'react';

import {
  formatDurationTextZh,
  formatLegendName,
  formatLocalDateTime,
  formatObservedTimeLocal,
  formatSignedRp,
  formatThousands,
  translateBadgeName,
  translateBanReason,
  translateEvidenceModule,
  translateSessionStatus,
  translateSplitLabel,
} from '../../api/legends';
import type { Snapshot } from '../../api/types';
import { LegendAvatar } from '../../components/LegendAvatar';
import { PartyBreakdownSection } from './PartyBreakdownSection';
import {
  cleanSharePct,
  formatBanRemaining,
  formatSignedAvgRp,
  isSessionActiveStatus,
  parseSessionPosNeg,
  parseSharePctValue,
  resolveRarityDisplay,
  translateBadgeCategory,
  type CosmeticDisplayItem,
  type NormalizedPartyItem,
} from './profileUtils';

export interface ProfileAnalyticsTabProps {
  snapshot: Snapshot;
  normalizedParty: NormalizedPartyItem[];
  totalPartyGames: number;
  cosmeticItems: CosmeticDisplayItem[];
  onTryAlsNameLookup?: (displayName: string) => void;
}

export const ProfileAnalyticsTab = memo(function ProfileAnalyticsTab({
  snapshot,
  normalizedParty,
  totalPartyGames,
  cosmeticItems,
  onTryAlsNameLookup,
}: ProfileAnalyticsTabProps) {
  const grindSessions = useMemo(() => snapshot.grind_sessions ?? [], [snapshot.grind_sessions]);
  const rankedLegends = snapshot.ranked_legends ?? [];
  const splitFinishes = snapshot.split_finishes ?? [];
  const accountBadges = snapshot.account_badges ?? [];
  const legendBadges = snapshot.legend_badges ?? [];
  const isApexRanked = snapshot.player.source === 'apex_ranked';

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

  return (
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
            <div className="kpi-strip" style={{ marginBottom: 16 }} aria-label="上分会话汇总统计">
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
                <div className="kpi-sub tabular">共 {grindSessionSummary.bestSessionGames} 局</div>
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
                <article key={`${s.started_label}-${idx}`} className="session-card">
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
                    <div className="hint-text tabular">场均 {formatSignedRp(avgRpPerGame)} RP</div>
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
          <PartyBreakdownSection normalizedParty={normalizedParty} />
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

                  <div className="hint-text tabular" style={{ textAlign: 'right' }}>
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
          <div role="region" aria-label="当前英雄装扮配置" style={{ marginBottom: 18 }}>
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
                    {ev.source_label}（{translateEvidenceModule(ev.module)}）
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
  );
});
