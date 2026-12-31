import type { ShareReport } from '../../api/types';
import {
  resolveRankTheme,
  TIER_PALETTE,
  type RankVisualTheme,
} from '../../components/RankEmblem';

export const SHARE_PNG_WIDTH = 1200;
export const SHARE_PNG_HEIGHT = 675;

const FONT_UI =
  '"Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", sans-serif';
const FONT_DISPLAY =
  '"Bahnschrift", "Segoe UI Variable Display", "Segoe UI", sans-serif';
const MAX_ORIGIN_BADGE_W = 360;
const ORIGIN_BADGE_PADDING_W = 38;
const MAX_ORIGIN_BADGE_TEXT_W = MAX_ORIGIN_BADGE_W - ORIGIN_BADGE_PADDING_W;

function truncateForCanvas(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (maxWidth <= 0) return '…';
  if (ctx.measureText(text).width <= maxWidth) return text;

  const chars = Array.from(text);
  if (chars.length <= 1) return '…';

  let lo = 1;
  let hi = chars.length - 1;
  let best = 0;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const candidate = `${chars.slice(0, mid).join('')}…`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return best > 0 ? `${chars.slice(0, best).join('')}…` : '…';
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function tracePolygon(
  ctx: CanvasRenderingContext2D,
  points: ReadonlyArray<readonly [number, number]>,
): void {
  if (points.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(points[0]![0], points[0]![1]);
  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(points[i]![0], points[i]![1]);
  }
  ctx.closePath();
}

function tracePolyline(
  ctx: CanvasRenderingContext2D,
  points: ReadonlyArray<readonly [number, number]>,
): void {
  if (points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0]![0], points[0]![1]);
  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(points[i]![0], points[i]![1]);
  }
}

function makeLinearFill(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  stops: ReadonlyArray<readonly [number, string]>,
  fallback: string,
): string | CanvasGradient {
  if (typeof ctx.createLinearGradient !== 'function') {
    return fallback;
  }
  const grad = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color);
  }
  return grad;
}

/**
 * Sculpted dual-facet crimson Apex chevron brand emblem for the broadcast card header.
 */
function drawBrandMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  const s = size / 36;

  // Obsidian matte tile container
  drawRoundedRect(ctx, 0, 0, size, size, 9 * s);
  ctx.fillStyle = makeLinearFill(
    ctx,
    0,
    0,
    size,
    size,
    [
      [0, '#191d28'],
      [0.55, '#11141c'],
      [1, '#090a0f'],
    ],
    '#141720',
  );
  ctx.fill();
  ctx.strokeStyle = makeLinearFill(
    ctx,
    0,
    0,
    size,
    size,
    [
      [0, 'rgba(255, 118, 128, 0.52)'],
      [0.45, 'rgba(255, 255, 255, 0.12)'],
      [1, 'rgba(52, 211, 153, 0.28)'],
    ],
    'rgba(255, 255, 255, 0.12)',
  );
  ctx.lineWidth = 1;
  ctx.stroke();

  // Subtle ambient crimson core glow
  if (typeof ctx.createRadialGradient === 'function') {
    const glow = ctx.createRadialGradient(
      18 * s,
      17 * s,
      1 * s,
      18 * s,
      17 * s,
      13 * s,
    );
    glow.addColorStop(0, 'rgba(230, 57, 70, 0.26)');
    glow.addColorStop(1, 'rgba(230, 57, 70, 0)');
    ctx.fillStyle = glow;
    drawRoundedRect(ctx, 1, 1, size - 2, size - 2, 8 * s);
    ctx.fill();
  }

  // Left sculpted vermilion-crimson facet (lit)
  tracePolygon(ctx, [
    [18 * s, 6.2 * s],
    [18 * s, 14.8 * s],
    [12.5 * s, 26.2 * s],
    [7.2 * s, 26.2 * s],
  ]);
  ctx.fillStyle = makeLinearFill(
    ctx,
    8 * s,
    6 * s,
    18 * s,
    26 * s,
    [
      [0, '#ff7b86'],
      [0.5, '#e63946'],
      [1, '#c81e30'],
    ],
    '#ef4b57',
  );
  ctx.fill();

  // Right sculpted crimson facet (shaded)
  tracePolygon(ctx, [
    [18 * s, 6.2 * s],
    [28.8 * s, 26.2 * s],
    [23.5 * s, 26.2 * s],
    [18 * s, 14.8 * s],
  ]);
  ctx.fillStyle = makeLinearFill(
    ctx,
    18 * s,
    6 * s,
    28 * s,
    26 * s,
    [
      [0, '#e63946'],
      [0.55, '#be1b2c'],
      [1, '#881322'],
    ],
    '#c81e30',
  );
  ctx.fill();

  // Crisp metallic crest ridge highlight
  tracePolyline(ctx, [
    [8.8 * s, 25.5 * s],
    [18 * s, 7.5 * s],
    [27.2 * s, 25.5 * s],
  ]);
  ctx.strokeStyle = 'rgba(255, 224, 228, 0.45)';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // Sleek jade telemetry bar
  drawRoundedRect(ctx, 13.4 * s, 24.4 * s, 9.2 * s, 2.8 * s, 1.4 * s);
  ctx.fillStyle = '#34d399';
  ctx.fill();

  ctx.restore();
}

/**
 * Multi-facet metallic obsidian-titanium rank shield rendered natively on Canvas 2D.
 */
function drawCanvasRankShield(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  theme: RankVisualTheme,
): void {
  const palette = TIER_PALETTE[theme.tier];
  const scale = 1.48;
  const pt = (x: number, y: number): readonly [number, number] => [
    (x - 32) * scale,
    (y - 32) * scale,
  ];

  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Soft ambient tier halo behind crest
  if (typeof ctx.createRadialGradient === 'function') {
    const aura = ctx.createRadialGradient(0, -2, 6, 0, 0, 58);
    aura.addColorStop(0, theme.glow);
    aura.addColorStop(1, 'rgba(17, 19, 25, 0)');
    ctx.fillStyle = aura;
    ctx.fillRect(-60, -60, 120, 120);
  }

  // Tier wing blades (Predator / Master / Diamond / Platinum)
  if (theme.tier === 'predator') {
    const leftWing = [pt(12, 15), pt(2.5, 9.5), pt(8, 24), pt(14, 26)];
    const rightWing = [pt(52, 15), pt(61.5, 9.5), pt(56, 24), pt(50, 26)];
    ctx.fillStyle = makeLinearFill(
      ctx,
      -42,
      -30,
      42,
      10,
      [
        [0, theme.secondary],
        [0.5, theme.primary],
        [1, palette.deep],
      ],
      theme.primary,
    );
    tracePolygon(ctx, leftWing);
    ctx.fill();
    tracePolygon(ctx, rightWing);
    ctx.fill();

    ctx.fillStyle = palette.metallicMid;
    tracePolygon(ctx, [pt(10, 27), pt(4, 30.5), pt(11, 40), pt(16, 37)]);
    ctx.fill();
    tracePolygon(ctx, [pt(54, 27), pt(60, 30.5), pt(53, 40), pt(48, 37)]);
    ctx.fill();

    ctx.fillStyle = theme.secondary;
    tracePolygon(ctx, [pt(32, 1.5), pt(37, 9), pt(32, 7), pt(27, 9)]);
    ctx.fill();
  } else if (theme.tier === 'master') {
    ctx.fillStyle = makeLinearFill(
      ctx,
      -40,
      -26,
      40,
      10,
      [
        [0, theme.secondary],
        [0.5, theme.primary],
        [1, palette.deep],
      ],
      theme.primary,
    );
    tracePolygon(ctx, [pt(13, 17), pt(4, 12.5), pt(9, 26), pt(15, 28)]);
    ctx.fill();
    tracePolygon(ctx, [pt(51, 17), pt(60, 12.5), pt(55, 26), pt(49, 28)]);
    ctx.fill();

    ctx.fillStyle = theme.secondary;
    tracePolygon(ctx, [pt(32, 2.5), pt(36, 9), pt(32, 7.2), pt(28, 9)]);
    ctx.fill();
  } else if (theme.tier === 'diamond' || theme.tier === 'platinum') {
    ctx.fillStyle = palette.metallicMid;
    ctx.globalAlpha = 0.82;
    tracePolygon(ctx, [pt(12, 18), pt(5.5, 15.5), pt(9, 27), pt(14, 28)]);
    ctx.fill();
    tracePolygon(ctx, [pt(52, 18), pt(58.5, 15.5), pt(55, 27), pt(50, 28)]);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Outer armored obsidian-titanium shield plate
  const outerShield = [
    pt(32, 5),
    pt(54, 14.5),
    pt(50.5, 43.5),
    pt(32, 59),
    pt(13.5, 43.5),
    pt(10, 14.5),
  ];
  tracePolygon(ctx, outerShield);
  ctx.fillStyle = makeLinearFill(
    ctx,
    0,
    -42,
    0,
    42,
    [
      [0, '#161922'],
      [0.52, '#0e1017'],
      [1, '#090a0f'],
    ],
    '#12151e',
  );
  ctx.fill();

  // Dual-tone brushed metallic bevel rim
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = makeLinearFill(
    ctx,
    -36,
    -42,
    36,
    42,
    [
      [0, '#ffffff'],
      [0.18, theme.secondary],
      [0.52, theme.primary],
      [0.82, palette.deep],
      [1, theme.primary],
    ],
    theme.primary,
  );
  ctx.stroke();

  // Recessed inner bevel facet
  const innerShield = [
    pt(32, 10.5),
    pt(48.8, 18),
    pt(46, 41),
    pt(32, 53),
    pt(18, 41),
    pt(15.2, 18),
  ];
  tracePolygon(ctx, innerShield);
  if (typeof ctx.createRadialGradient === 'function') {
    const innerAura = ctx.createRadialGradient(0, -4, 2, 0, 0, 32);
    innerAura.addColorStop(0, theme.bgSoft);
    innerAura.addColorStop(1, 'rgba(9, 10, 15, 0)');
    ctx.fillStyle = innerAura;
    ctx.fill();
  }
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = theme.border;
  ctx.stroke();

  // Crisp upper-left inner specular highlight
  tracePolyline(ctx, [pt(15.8, 18.2), pt(32, 11), pt(48.2, 18.2)]);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Split-lit centerpiece metallic fills
  const lightFacet = makeLinearFill(
    ctx,
    -18,
    -28,
    6,
    24,
    [
      [0, '#ffffff'],
      [0.26, theme.secondary],
      [0.74, theme.primary],
      [1, palette.metallicMid],
    ],
    theme.secondary,
  );
  const darkFacet = makeLinearFill(
    ctx,
    0,
    -26,
    22,
    26,
    [
      [0, theme.primary],
      [0.6, palette.metallicMid],
      [1, palette.deep],
    ],
    theme.primary,
  );

  if (theme.tier === 'predator' || theme.tier === 'master') {
    // Split-facet crest jewel
    tracePolygon(ctx, [pt(32, 13.5), pt(32, 46), pt(20.8, 28.5)]);
    ctx.fillStyle = lightFacet;
    ctx.fill();
    tracePolygon(ctx, [pt(32, 13.5), pt(43.2, 28.5), pt(32, 46)]);
    ctx.fillStyle = darkFacet;
    ctx.fill();

    // Recessed obsidian inner mask + luminous core gem
    tracePolygon(ctx, [pt(32, 20.5), pt(37.4, 28.5), pt(32, 37.5), pt(26.6, 28.5)]);
    ctx.fillStyle = '#090a0f';
    ctx.globalAlpha = 0.8;
    ctx.fill();
    ctx.globalAlpha = 1;

    tracePolygon(ctx, [pt(32, 23.4), pt(35.2, 28.5), pt(32, 33.8), pt(28.8, 28.5)]);
    ctx.fillStyle = theme.secondary;
    ctx.fill();

    // Micro upper specular glint
    tracePolygon(ctx, [pt(32, 23.4), pt(35.2, 28.5), pt(32, 28.5)]);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.fill();

    // Side armored wing shoulders
    tracePolygon(ctx, [pt(18.2, 21.5), pt(24.5, 26.8), pt(21.5, 33), pt(16.2, 26)]);
    ctx.fillStyle = palette.wingAccent;
    ctx.globalAlpha = 0.82;
    ctx.fill();
    tracePolygon(ctx, [pt(45.8, 21.5), pt(39.5, 26.8), pt(42.5, 33), pt(47.8, 26)]);
    ctx.fillStyle = theme.primary;
    ctx.fill();
    ctx.globalAlpha = 1;
  } else if (theme.tier === 'diamond' || theme.tier === 'platinum') {
    tracePolygon(ctx, [pt(32, 14), pt(32, 45), pt(19.5, 29)]);
    ctx.fillStyle = lightFacet;
    ctx.fill();
    tracePolygon(ctx, [pt(32, 14), pt(44.5, 29), pt(32, 45)]);
    ctx.fillStyle = darkFacet;
    ctx.fill();

    // Crown table reflection
    tracePolygon(ctx, [pt(32, 19), pt(38.5, 28.5), pt(32, 33.5), pt(25.5, 28.5)]);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.fill();

    tracePolyline(ctx, [pt(20.2, 29), pt(32, 24.5), pt(43.8, 29)]);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  } else if (
    theme.tier === 'gold' ||
    theme.tier === 'silver' ||
    theme.tier === 'bronze'
  ) {
    tracePolygon(ctx, [pt(32, 15), pt(32, 24.5), pt(25.5, 35.5), pt(19, 35.5)]);
    ctx.fillStyle = lightFacet;
    ctx.fill();
    tracePolygon(ctx, [pt(32, 15), pt(45, 35.5), pt(38.5, 35.5), pt(32, 24.5)]);
    ctx.fillStyle = darkFacet;
    ctx.fill();

    tracePolygon(ctx, [pt(32, 29), pt(39.5, 41), pt(32, 38.5), pt(24.5, 41)]);
    ctx.fillStyle = theme.primary;
    ctx.fill();
  } else {
    tracePolygon(ctx, [
      pt(32, 18),
      pt(43, 36),
      pt(37.5, 36),
      pt(32, 26.8),
      pt(26.5, 36),
      pt(21, 36),
    ]);
    ctx.fillStyle = lightFacet;
    ctx.fill();
    tracePolygon(ctx, [pt(32, 31.5), pt(36.5, 38.5), pt(32, 42), pt(27.5, 38.5)]);
    ctx.fillStyle = theme.primary;
    ctx.fill();
  }

  // Faceted diamond division pips along bottom bevel
  const pipCount =
    theme.division === 'I'
      ? 4
      : theme.division === 'II'
        ? 3
        : theme.division === 'III'
          ? 2
          : theme.division === 'IV'
            ? 1
            : 0;

  if (pipCount > 0) {
    for (let i = 0; i < 4; i += 1) {
      const active = i < pipCount;
      const px = (23 + i * 6 - 32) * scale;
      const py = (49.5 - 32) * scale;
      const r = (active ? 2.3 : 1.5) * scale;
      tracePolygon(ctx, [
        [px, py - r],
        [px + r, py],
        [px, py + r],
        [px - r, py],
      ]);
      ctx.fillStyle = active ? theme.secondary : 'rgba(255, 255, 255, 0.14)';
      ctx.fill();
    }
  }

  ctx.restore();
}

function resolveOriginTagStyle(badgeText: string): {
  bg: string;
  fg: string;
  dot: string;
} {
  if (badgeText === '用户手动导入' || badgeText.includes('手动')) {
    return {
      bg: 'rgba(251, 191, 36, 0.12)',
      fg: '#fbbf24',
      dot: '#fbbf24',
    };
  }
  if (badgeText === '离线样本' || badgeText.includes('离线')) {
    return {
      bg: 'rgba(255, 255, 255, 0.06)',
      fg: '#cbd5e1',
      dot: '#94a3b8',
    };
  }
  return {
    bg: 'rgba(52, 211, 153, 0.12)',
    fg: '#34d399',
    dot: '#34d399',
  };
}

/**
 * Pure local 1200x675 Obsidian Editorial v0.5.0 PNG share card renderer.
 * Strictly draws only sanitized ShareReport fields (no UIDs, no teammates, no URLs, no paths).
 */
export function drawShareCardCanvas(
  canvas: HTMLCanvasElement,
  report: ShareReport,
): void {
  canvas.width = SHARE_PNG_WIDTH;
  canvas.height = SHARE_PNG_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const rankTheme = resolveRankTheme(report.rank_label);

  // 1. Deep Obsidian canvas backdrop
  ctx.fillStyle = '#090a0e';
  ctx.fillRect(0, 0, SHARE_PNG_WIDTH, SHARE_PNG_HEIGHT);

  // Subtle ambient upper-right tier lighting glow (gracefully skipped in minimal mock contexts)
  if (typeof ctx.createRadialGradient === 'function') {
    const tierGlow = ctx.createRadialGradient(990, 108, 24, 990, 108, 520);
    tierGlow.addColorStop(0, rankTheme.glow);
    tierGlow.addColorStop(0.55, 'rgba(17, 19, 25, 0.08)');
    tierGlow.addColorStop(1, 'rgba(9, 10, 14, 0)');
    ctx.fillStyle = tierGlow;
    ctx.fillRect(0, 0, SHARE_PNG_WIDTH, SHARE_PNG_HEIGHT);

    const vermilionWhisper = ctx.createRadialGradient(170, 56, 12, 170, 56, 360);
    vermilionWhisper.addColorStop(0, 'rgba(230, 57, 70, 0.065)');
    vermilionWhisper.addColorStop(1, 'rgba(9, 10, 14, 0)');
    ctx.fillStyle = vermilionWhisper;
    ctx.fillRect(0, 0, SHARE_PNG_WIDTH, SHARE_PNG_HEIGHT);
  }

  // 2. Slim 3px vermilion studio accent bar across top edge
  ctx.fillStyle = '#e63946';
  ctx.fillRect(0, 0, SHARE_PNG_WIDTH, 3);

  // 3. Single calm flat matte chassis card (#111319) with 1px subtle specular rim
  const chassisX = 44;
  const chassisY = 38;
  const chassisW = SHARE_PNG_WIDTH - 88;
  const chassisH = SHARE_PNG_HEIGHT - 76;

  drawRoundedRect(ctx, chassisX, chassisY, chassisW, chassisH, 16);
  ctx.fillStyle = '#111319';
  ctx.fill();

  // Whisper-subtle ambient tier reflection inside upper-right corner of matte chassis
  if (
    typeof ctx.clip === 'function' &&
    typeof ctx.createRadialGradient === 'function'
  ) {
    ctx.save();
    drawRoundedRect(ctx, chassisX, chassisY, chassisW, chassisH, 16);
    ctx.clip();
    const innerGlow = ctx.createRadialGradient(1020, 88, 10, 1020, 88, 420);
    innerGlow.addColorStop(0, rankTheme.bgSoft);
    innerGlow.addColorStop(1, 'rgba(17, 19, 25, 0)');
    ctx.fillStyle = innerGlow;
    ctx.fillRect(chassisX, chassisY, chassisW, chassisH);
    ctx.restore();
  }

  drawRoundedRect(ctx, chassisX, chassisY, chassisW, chassisH, 16);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Crisp 1px top inner specular sheen on chassis
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.fillRect(chassisX + 20, chassisY + 1, chassisW - 40, 1);

  const contentX = 84;
  const contentW = SHARE_PNG_WIDTH - contentX * 2; // 1032px

  // 4. Header Row: Sculpted dual-facet crimson brand mark + clean title + borderless tinted origin tag
  drawBrandMark(ctx, contentX, 74, 34);

  ctx.fillStyle = '#f1f3f7';
  ctx.font = `600 20px ${FONT_UI}`;
  ctx.fillText('ApexDesk · 排位战报', contentX + 48, 98);

  // Borderless soft-tinted origin tag (ZERO harsh pill border)
  const originStyle = resolveOriginTagStyle(report.origin_badge);
  ctx.font = `500 14.5px ${FONT_UI}`;
  const badgeText = truncateForCanvas(ctx, report.origin_badge, MAX_ORIGIN_BADGE_TEXT_W);
  const badgeTextW = Math.min(MAX_ORIGIN_BADGE_TEXT_W, ctx.measureText(badgeText).width);
  const badgeW = badgeTextW + ORIGIN_BADGE_PADDING_W;
  const badgeH = 32;
  const badgeX = contentX + contentW - badgeW;
  const badgeY = 75;

  drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 7);
  ctx.fillStyle = originStyle.bg;
  ctx.fill();

  drawRoundedRect(ctx, badgeX + 13, badgeY + 13, 6, 6, 3);
  ctx.fillStyle = originStyle.dot;
  ctx.fill();

  ctx.fillStyle = originStyle.fg;
  ctx.fillText(badgeText, badgeX + 25, badgeY + 21);

  // Whisper-thin header hairline separator
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.fillRect(contentX, 132, contentW, 1);

  // 5. Identity Hero Row: Multi-facet metallic rank shield + Player Name + Rank/Window Subtitle
  drawCanvasRankShield(ctx, contentX + 46, 220, rankTheme);

  const textStartX = contentX + 114;
  const maxIdentityW = contentW - 114;

  ctx.fillStyle = '#f8fafc';
  ctx.font = `600 42px "Segoe UI Variable Display", ${FONT_UI}`;
  const fittedPlayer = truncateForCanvas(ctx, report.player_label, maxIdentityW);
  ctx.fillText(fittedPlayer, textStartX, 212);

  // Subtitle: rank label in tier highlight + muted bullet + window label in neutral secondary
  ctx.font = `600 21px ${FONT_UI}`;
  const rankText = truncateForCanvas(ctx, report.rank_label, maxIdentityW * 0.58);
  ctx.fillStyle = rankTheme.secondary;
  ctx.fillText(rankText, textStartX, 252);

  const rankWidth = ctx.measureText(rankText).width;
  const sepText = '  ·  ';
  ctx.font = `500 19px ${FONT_UI}`;
  ctx.fillStyle = '#646f84';
  ctx.fillText(sepText, textStartX + rankWidth, 252);

  const sepWidth = ctx.measureText(sepText).width;
  const remainingW = Math.max(80, maxIdentityW - rankWidth - sepWidth);
  ctx.fillStyle = '#98a2b3';
  ctx.fillText(
    truncateForCanvas(ctx, report.window_label, remainingW),
    textStartX + rankWidth + sepWidth,
    252,
  );

  // 6. Unified Hairline 4-Column KPI Strip (#151821)
  const isNeg =
    report.net_rp_label.startsWith('−') || report.net_rp_label.startsWith('-');
  const isPos = report.net_rp_label.startsWith('+');

  const kpiColumns = [
    {
      label: '已记录净 RP',
      value: report.net_rp_label,
      color: isPos ? '#34d399' : isNeg ? '#f87171' : '#f1f3f7',
      accent: isPos ? '#34d399' : isNeg ? '#f87171' : '#646f84',
      sub: report.window_label,
    },
    {
      label: '最高已知伤害',
      value: report.max_damage_label,
      color: '#f1f3f7',
      accent: '#38bdf8',
      sub: `平均 ${report.avg_damage_label}`,
    },
    {
      label: '伤害记录覆盖',
      value: report.damage_coverage_label,
      color: '#38bdf8',
      accent: '#38bdf8',
      sub: '仅计含独立 Damage 对局',
    },
    {
      label: '已记录击杀',
      value: report.kills_label,
      color: '#f1f3f7',
      accent: rankTheme.primary,
      sub: '不含未记录局推算',
    },
  ];

  const stripY = 308;
  const stripH = 212;
  const colW = contentW / 4; // 258px per column

  drawRoundedRect(ctx, contentX, stripY, contentW, stripH, 12);
  ctx.fillStyle = '#151821';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Subtle top inner specular hairline inside strip
  ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
  ctx.fillRect(contentX + 14, stripY + 1, contentW - 28, 1);

  // 3 whisper-thin vertical hairlines dividing the 4 columns
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  for (let i = 1; i < 4; i += 1) {
    ctx.fillRect(contentX + i * colW, stripY + 1, 1, stripH - 2);
  }

  kpiColumns.forEach((col, i) => {
    const cellX = contentX + i * colW;
    const padX = 26;
    const maxCellW = colW - padX * 2;

    // Restrained studio micro-accent dash
    drawRoundedRect(ctx, cellX + padX, stripY + 26, 22, 2.5, 1.25);
    ctx.fillStyle = col.accent;
    ctx.globalAlpha = 0.85;
    ctx.fill();
    ctx.globalAlpha = 1;

    // Metric label
    ctx.fillStyle = '#98a2b3';
    ctx.font = `500 15px ${FONT_UI}`;
    ctx.fillText(col.label, cellX + padX, stripY + 56);

    // Big sculpted display numeral (auto-shrinking so large numbers never overflow)
    let fontSize = 44;
    ctx.font = `600 ${fontSize}px ${FONT_DISPLAY}`;
    while (ctx.measureText(col.value).width > maxCellW && fontSize > 20) {
      fontSize -= 2;
      ctx.font = `600 ${fontSize}px ${FONT_DISPLAY}`;
    }
    const fittedValue = truncateForCanvas(ctx, col.value, maxCellW);
    ctx.fillStyle = col.color;
    ctx.fillText(fittedValue, cellX + padX, stripY + 130);

    // Clean Chinese sub-label
    ctx.fillStyle = '#646f84';
    ctx.font = `400 13.5px ${FONT_UI}`;
    ctx.fillText(
      truncateForCanvas(ctx, col.sub, maxCellW),
      cellX + padX,
      stripY + 178,
    );
  });

  // 7. Clean quiet footer disclaimer with subtle hairline separator
  ctx.fillStyle = 'rgba(255, 255, 255, 0.055)';
  ctx.fillRect(contentX, 558, contentW, 1);

  ctx.fillStyle = '#646f84';
  ctx.font = `400 14.5px ${FONT_UI}`;
  ctx.fillText(
    truncateForCanvas(ctx, report.disclaimer, contentW - 180),
    contentX,
    598,
  );

  // Quiet right-aligned broadcast stamp
  const stamp = 'APEXDESK · 1200×675';
  ctx.font = `500 12.5px ${FONT_DISPLAY}`;
  const stampW = ctx.measureText(stamp).width;
  ctx.fillStyle = '#475166';
  ctx.fillText(stamp, contentX + contentW - stampW, 597);
}
