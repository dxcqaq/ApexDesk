import { memo, useEffect, useId, useMemo, useState } from 'react';
import { formatLegendName, formatSignedRp, formatThousands } from '../api/legends';
import type { RankedCard } from '../api/types';

const UNSAFE_SVG_ID_RE = /[^a-zA-Z0-9_-]/g;

export interface RpTimelineProps {
  cards: RankedCard[];
  currentRp: number | null;
  gapWarning: string | null;
}

interface PlotPoint {
  x: number;
  y: number;
  card: RankedCard & { rp_after: number };
}

const CHART_WIDTH = 680;
const CHART_HEIGHT = 172;
const PAD_LEFT = 68;
const PAD_RIGHT = 38;
const PAD_TOP = 30;
const PAD_BOTTOM = 36;
const PLOT_W = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_H = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;
const BASELINE_Y = CHART_HEIGHT - PAD_BOTTOM;

/**
 * Monotone cubic Bezier path (Fritsch-Carlson) so the curve glides smoothly
 * through every exact RP point without ever overshooting local extrema.
 */
function buildMonotonePath(pts: PlotPoint[]): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)}`;
  if (pts.length === 2) {
    return `M ${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)} L ${pts[1]!.x.toFixed(1)} ${pts[1]!.y.toFixed(1)}`;
  }

  const n = pts.length;
  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];

  for (let i = 0; i < n - 1; i += 1) {
    const dxi = Math.max(1e-4, pts[i + 1]!.x - pts[i]!.x);
    const dyi = pts[i + 1]!.y - pts[i]!.y;
    dx.push(dxi);
    dy.push(dyi);
    slopes.push(dyi / dxi);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = slopes[0]!;
  tangents[n - 1] = slopes[n - 2]!;

  for (let i = 1; i < n - 1; i += 1) {
    const m0 = slopes[i - 1]!;
    const m1 = slopes[i]!;
    if (m0 * m1 <= 0) {
      tangents[i] = 0;
    } else {
      const w0 = 2 * dx[i]! + dx[i - 1]!;
      const w1 = dx[i]! + 2 * dx[i - 1]!;
      tangents[i] = (w0 + w1) / (w0 / m0 + w1 / m1);
    }
  }

  let d = `M ${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = pts[i]!;
    const p1 = pts[i + 1]!;
    const seg = dx[i]! / 3;
    const c1x = p0.x + seg;
    const c1y = p0.y + tangents[i]! * seg;
    const c2x = p1.x - seg;
    const c2y = p1.y - tangents[i + 1]! * seg;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

export const RpTimeline = memo(function RpTimeline({
  cards,
  currentRp,
  gapWarning,
}: RpTimelineProps) {
  const rawId = useId();
  const uid = useMemo(() => rawId.replace(UNSAFE_SVG_ID_RE, ''), [rawId]);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  useEffect(() => {
    setHoveredIdx(null);
  }, [cards]);

  const chart = useMemo(() => {
    // Chart renders oldest -> newest using only valid rp_after values (no interpolation)
    const validChronological = [...cards]
      .reverse()
      .filter((c): c is RankedCard & { rp_after: number } => c.rp_after !== null);

    if (validChronological.length === 0) {
      return null;
    }

    const latestCardRp = validChronological[validChronological.length - 1]?.rp_after ?? null;
    const values = validChronological.map((c) => c.rp_after);
    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    const midVal = Math.round((minVal + maxVal) / 2);
    const span = Math.max(1, maxVal - minVal);
    const netWindowDelta = validChronological.reduce((acc, c) => acc + c.rp_delta, 0);

    const points: PlotPoint[] = validChronological.map((card, idx) => {
      const x =
        validChronological.length === 1
          ? PAD_LEFT + PLOT_W / 2
          : PAD_LEFT + (PLOT_W * idx) / (validChronological.length - 1);
      const y =
        validChronological.length === 1 || maxVal === minVal
          ? PAD_TOP + PLOT_H / 2
          : PAD_TOP + PLOT_H - ((card.rp_after - minVal) / span) * PLOT_H;
      return { x, y, card };
    });

    const linePath = buildMonotonePath(points);
    const firstPt = points[0]!;
    const lastPt = points[points.length - 1]!;
    const areaPath =
      points.length > 1
        ? `${linePath} L ${lastPt.x.toFixed(1)} ${BASELINE_Y.toFixed(1)} L ${firstPt.x.toFixed(1)} ${BASELINE_Y.toFixed(1)} Z`
        : '';

    const minIdx = values.indexOf(minVal);
    const maxIdx = values.indexOf(maxVal);
    const dense = points.length > 8;
    const labelStride = points.length > 14 ? 3 : 2;
    const hasEndedAt = validChronological.some((c) => c.ended_at_utc);

    return {
      latestCardRp,
      minVal,
      maxVal,
      midVal,
      netWindowDelta,
      points,
      linePath,
      areaPath,
      minIdx,
      maxIdx,
      dense,
      labelStride,
      hasEndedAt,
    };
  }, [cards]);

  if (!chart) {
    return null;
  }

  const {
    latestCardRp,
    minVal,
    maxVal,
    midVal,
    netWindowDelta,
    points,
    linePath,
    areaPath,
    minIdx,
    maxIdx,
    dense,
    labelStride,
    hasEndedAt,
  } = chart;

  const profileDiff =
    currentRp !== null && latestCardRp !== null && currentRp !== latestCardRp
      ? currentRp - latestCardRp
      : null;

  const width = CHART_WIDTH;
  const height = CHART_HEIGHT;
  const padLeft = PAD_LEFT;
  const padRight = PAD_RIGHT;
  const padTop = PAD_TOP;
  const plotH = PLOT_H;
  const baselineY = BASELINE_Y;

  const areaGradId = `rp-area-${uid}`;
  const lineGradId = `rp-line-${uid}`;
  const glowFilterId = `rp-glow-${uid}`;

  const shouldShowValueLabel = (idx: number) => {
    if (hoveredIdx === idx) return true;
    if (hoveredIdx !== null && Math.abs(hoveredIdx - idx) === 1 && dense) return false;
    if (!dense) return true;
    return idx === 0 || idx === points.length - 1 || idx === minIdx || idx === maxIdx || idx % labelStride === 0;
  };

  const shouldShowAxisLabel = (idx: number) => {
    if (hoveredIdx === idx) return true;
    if (points.length <= 9) return true;
    return idx === 0 || idx === points.length - 1 || idx % labelStride === 0;
  };

  const activePoint = hoveredIdx !== null ? points[hoveredIdx] ?? null : null;

  return (
    <div className="card">
      <div className="card-header" style={{ marginBottom: 10 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: 14 }}>赛后 RP 走势（旧 → 新）</h3>
            <span
              className="tabular"
              style={{
                fontSize: 11.5,
                padding: '2px 8px',
                borderRadius: 999,
                background: netWindowDelta >= 0 ? 'var(--rp-pos-soft)' : 'var(--rp-neg-soft)',
                border: `1px solid ${netWindowDelta >= 0 ? 'var(--rp-pos-border)' : 'var(--rp-neg-border)'}`,
                color: netWindowDelta >= 0 ? 'var(--rp-pos)' : 'var(--rp-neg)',
                fontWeight: 700,
              }}
            >
              区间净计 {formatSignedRp(netWindowDelta)} RP
            </span>
          </div>
          <p className="hint-text" style={{ marginTop: 3 }}>
            {activePoint ? (
              <span style={{ color: 'var(--text-primary)' }}>
                第 {activePoint.card.display_order} 局 · {formatLegendName(activePoint.card.legend)} · 赛后{' '}
                <strong className="tabular">{formatThousands(activePoint.card.rp_after)} RP</strong>（
                <span
                  className="tabular"
                  style={{
                    color: activePoint.card.rp_delta >= 0 ? 'var(--rp-pos)' : 'var(--rp-neg)',
                    fontWeight: 700,
                  }}
                >
                  {formatSignedRp(activePoint.card.rp_delta)}
                </span>
                ）
              </span>
            ) : hasEndedAt ? (
              '按来源时间戳与记录顺序展示，悬停节点查看单局详情，缺值不插值'
            ) : (
              '来源未提供逐局结束时间，按窗口顺序从旧到新展示（不生成空白日期）'
            )}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span
            className="tabular"
            style={{
              fontSize: 11.5,
              color: 'var(--text-secondary)',
              padding: '3px 9px',
              borderRadius: 8,
              background: 'rgba(255,255,255,0.035)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            峰值 {formatThousands(maxVal)} · 低点 {formatThousands(minVal)}
          </span>
          {profileDiff !== null && (
            <span className="badge badge-warn tabular">
              当前档案 {formatThousands(currentRp)} 对比最新对局 {formatThousands(latestCardRp)}（差值{' '}
              {formatSignedRp(profileDiff)}，不计作单局）
            </span>
          )}
        </div>
      </div>

      {gapWarning && (
        <div style={{ fontSize: 12, color: 'var(--warn-amber)', marginBottom: 8 }}>
          提示：{gapWarning}
        </div>
      )}

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 164, display: 'block', overflow: 'visible' }}
        role="img"
        aria-label="最近已记录排位的赛后 RP 走势图"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <defs>
          <linearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.28" />
            <stop offset="55%" stopColor="#38bdf8" stopOpacity="0.09" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.0" />
          </linearGradient>

          <linearGradient id={lineGradId} x1={padLeft} y1="0" x2={width - padRight} y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="55%" stopColor="#60a5fa" />
            <stop offset="100%" stopColor={netWindowDelta >= 0 ? '#10e5b5' : '#ff6252'} />
          </linearGradient>

          <filter id={glowFilterId} x="-10%" y="-20%" width="120%" height="140%">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Horizontal hairline reference gridlines */}
        <line
          x1={padLeft}
          y1={padTop}
          x2={width - padRight}
          y2={padTop}
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="1"
          strokeDasharray="2 4"
        />
        <text
          x={padLeft - 10}
          y={padTop + 3.5}
          textAnchor="end"
          fill="#8c99b2"
          fontSize="10"
          fontFamily='"Cascadia Mono", "Consolas", monospace'
        >
          {formatThousands(maxVal)}
        </text>

        {maxVal !== minVal && (
          <>
            <line
              x1={padLeft}
              y1={padTop + plotH / 2}
              x2={width - padRight}
              y2={padTop + plotH / 2}
              stroke="rgba(255,255,255,0.055)"
              strokeWidth="1"
              strokeDasharray="2 5"
            />
            <text
              x={padLeft - 10}
              y={padTop + plotH / 2 + 3.5}
              textAnchor="end"
              fill="#64728c"
              fontSize="9.5"
              fontFamily='"Cascadia Mono", "Consolas", monospace'
            >
              {formatThousands(midVal)}
            </text>
          </>
        )}

        <line
          x1={padLeft}
          y1={baselineY}
          x2={width - padRight}
          y2={baselineY}
          stroke="rgba(255,255,255,0.11)"
          strokeWidth="1"
        />
        <text
          x={padLeft - 10}
          y={baselineY + 3.5}
          textAnchor="end"
          fill="#8c99b2"
          fontSize="10"
          fontFamily='"Cascadia Mono", "Consolas", monospace'
        >
          {formatThousands(minVal)}
        </text>

        {/* Smooth vertical gradient area fill */}
        {areaPath && <path d={areaPath} fill={`url(#${areaGradId})`} />}

        {/* Smooth monotone curve with subtle luminous halo */}
        {points.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke={`url(#${lineGradId})`}
            strokeWidth="2.5"
            strokeLinejoin="round"
            strokeLinecap="round"
            filter={`url(#${glowFilterId})`}
          />
        )}

        {/* Sculpted data nodes & crisp localized labels */}
        {points.map((p, idx) => {
          const isGain = p.card.rp_delta >= 0;
          const color = isGain ? '#10e5b5' : '#ff6252';
          const isHovered = hoveredIdx === idx;
          const showValue = shouldShowValueLabel(idx);
          const showAxis = shouldShowAxisLabel(idx);
          const labelAbove = p.y - 14 >= 13;
          const valueY = labelAbove ? p.y - 12 : p.y + 19;

          return (
            <g
              key={p.card.display_order}
              tabIndex={0}
              aria-label={`第 ${p.card.display_order} 局 ${formatLegendName(p.card.legend)} 赛后 ${formatThousands(p.card.rp_after)} RP ${formatSignedRp(p.card.rp_delta)}`}
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => setHoveredIdx(idx)}
              onFocus={() => setHoveredIdx(idx)}
              onBlur={() => setHoveredIdx(null)}
            >
              {/* Subtle vertical guide drop line */}
              <line
                x1={p.x}
                y1={p.y + 6}
                x2={p.x}
                y2={baselineY}
                stroke={isHovered ? color : 'rgba(255,255,255,0.06)'}
                strokeOpacity={isHovered ? 0.5 : 1}
                strokeWidth={isHovered ? 1.2 : 1}
                strokeDasharray="2 3"
              />

              {/* Expanded invisible hit target for comfortable hover */}
              <circle cx={p.x} cy={p.y} r="15" fill="transparent" />

              {/* Outer ambient glow halo */}
              <circle
                cx={p.x}
                cy={p.y}
                r={isHovered ? 11.5 : 8.5}
                fill={color}
                fillOpacity={isHovered ? 0.24 : 0.14}
              />

              {/* Sculpted dark-halo ringed data point */}
              <circle
                cx={p.x}
                cy={p.y}
                r={isHovered ? 5.6 : 4.6}
                fill={color}
                stroke="#0c111b"
                strokeWidth="2.4"
              />
              {/* Specular inner jewel dot */}
              <circle cx={p.x} cy={p.y} r={isHovered ? 1.7 : 1.35} fill="#ffffff" fillOpacity="0.9" />

              {/* RP value readout with dark stroke halo for crystal-clear legibility */}
              {showValue && (
                <text
                  x={p.x}
                  y={valueY}
                  textAnchor="middle"
                  fill={isHovered ? '#ffffff' : '#e6edf8'}
                  stroke="#0d121d"
                  strokeWidth="3.5"
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  fontSize={isHovered ? '11.5' : '10.5'}
                  fontWeight="700"
                  fontFamily='"Cascadia Mono", "Consolas", monospace'
                >
                  {formatThousands(p.card.rp_after)}
                </text>
              )}

              {/* Bottom localized Chinese match index + delta */}
              {showAxis && (
                <g>
                  <text
                    x={p.x}
                    y={height - 16}
                    textAnchor="middle"
                    fill={isHovered ? '#e2e8f0' : '#8592ac'}
                    fontSize="9.5"
                    fontWeight={isHovered ? '700' : '500'}
                    fontFamily='"Microsoft YaHei UI", "Segoe UI", sans-serif'
                  >
                    第{p.card.display_order}局
                  </text>
                  <text
                    x={p.x}
                    y={height - 4}
                    textAnchor="middle"
                    fill={color}
                    fontSize="9.5"
                    fontWeight="700"
                    fontFamily='"Cascadia Mono", "Consolas", monospace'
                  >
                    {formatSignedRp(p.card.rp_delta)}
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
});
