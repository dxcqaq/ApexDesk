import { memo, useDeferredValue, useMemo, useState } from 'react';

import { formatLegendName, formatThousands, translateTrackerLabel } from '../../api/legends';
import type { LegendSummaryCard, Snapshot } from '../../api/types';
import { LegendAvatar, resolveLegendMeta } from '../../components/LegendAvatar';
import { SafeImage } from '../../components/SafeImage';
import { hasCareerTotalsData } from './profileUtils';

export interface ProfileLegendsTabProps {
  snapshot: Snapshot;
  allLegends: LegendSummaryCard[];
  onTryAlsNameLookup?: (displayName: string) => void;
}

export const ProfileLegendsTab = memo(function ProfileLegendsTab({
  snapshot,
  allLegends,
  onTryAlsNameLookup,
}: ProfileLegendsTabProps) {
  const [legendFilter, setLegendFilter] = useState('');
  const [prevProfileKey, setPrevProfileKey] = useState(snapshot.player.profile_key);

  if (prevProfileKey !== snapshot.player.profile_key) {
    setPrevProfileKey(snapshot.player.profile_key);
    setLegendFilter('');
  }

  const deferredLegendFilter = useDeferredValue(legendFilter);
  const career = snapshot.career_totals ?? null;
  const hasCareerNumbers = hasCareerTotalsData(career);
  const isApexRanked = snapshot.player.source === 'apex_ranked';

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

  const filteredLegends = useMemo(() => {
    const q = deferredLegendFilter.trim().toLowerCase();
    if (!q) return allLegends;
    return allLegends.filter((leg) => {
      const zh = formatLegendName(leg.name).toLowerCase();
      return leg.name.toLowerCase().includes(q) || zh.includes(q);
    });
  }, [allLegends, deferredLegendFilter]);

  return (
    <>
      {/* Unified Career Totals */}
      <section className="card" aria-label="账号完整生涯统计">
        <div className="card-header">
          <div>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>账号生涯累计统计</h3>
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
                <div className="kpi-value tabular num-display">{formatThousands(career.kills)}</div>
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
                <div className="kpi-value tabular num-display">{career.kd ?? '未记录'}</div>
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
          <p className="hint-text">未找到匹配 “{deferredLegendFilter}” 的英雄。</p>
        ) : (
          <div className="legend-portrait-grid">
            {filteredLegends.map((leg) => {
              const legMeta = resolveLegendMeta(leg.name);
              const zhName = formatLegendName(leg.name);
              return (
                <article key={leg.name} className="legend-portrait-card">
                  <div className="legend-portrait-stage">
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
  );
});
