import type { ShareReport } from '../../api/types';
import { resolveRankTheme } from '../../components/RankEmblem';

export const SHARE_PNG_WIDTH = 1200;
export const SHARE_PNG_HEIGHT = 675;

function truncateForCanvas(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawCanvasRankShield(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  primary: string,
  secondary: string,
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.moveTo(0, -40);
  ctx.lineTo(36, -24);
  ctx.lineTo(30, 18);
  ctx.lineTo(0, 42);
  ctx.lineTo(-30, 18);
  ctx.lineTo(-36, -24);
  ctx.closePath();
  ctx.fillStyle = '#141824';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = primary;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, -24);
  ctx.lineTo(18, -2);
  ctx.lineTo(0, 22);
  ctx.lineTo(-18, -2);
  ctx.closePath();
  ctx.fillStyle = secondary;
  ctx.globalAlpha = 0.85;
  ctx.fill();
  ctx.restore();
}

/**
 * Pure local 1200x675 PNG card renderer using local system fonts and original tactical geometry.
 * Strictly draws only sanitized ShareReport fields (no UIDs, no teammates, no URLs, no paths).
 */
export function drawShareCardCanvas(canvas: HTMLCanvasElement, report: ShareReport): void {
  canvas.width = SHARE_PNG_WIDTH;
  canvas.height = SHARE_PNG_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const rankTheme = resolveRankTheme(report.rank_label);

  // Obsidian studio background
  ctx.fillStyle = '#0c0f15';
  ctx.fillRect(0, 0, SHARE_PNG_WIDTH, SHARE_PNG_HEIGHT);

  // Subtle ambient rank-tier radial glow (gracefully skipped in minimal mock contexts)
  if (typeof ctx.createRadialGradient === 'function') {
    const glow = ctx.createRadialGradient(960, 140, 20, 960, 140, 460);
    glow.addColorStop(0, rankTheme.glow);
    glow.addColorStop(1, 'rgba(12, 15, 21, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, SHARE_PNG_WIDTH, SHARE_PNG_HEIGHT);
  }

  // Subtle vermilion studio top hairline
  ctx.fillStyle = '#e5483b';
  ctx.fillRect(0, 0, SHARE_PNG_WIDTH, 6);

  // Main elevated chassis card
  drawRoundedRect(ctx, 44, 40, SHARE_PNG_WIDTH - 88, SHARE_PNG_HEIGHT - 80, 18);
  ctx.fillStyle = '#141824';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Brand chevron + header label
  ctx.fillStyle = '#e5483b';
  ctx.beginPath();
  ctx.moveTo(96, 82);
  ctx.lineTo(118, 122);
  ctx.lineTo(107, 122);
  ctx.lineTo(96, 100);
  ctx.lineTo(85, 122);
  ctx.lineTo(74, 122);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#eceff5';
  ctx.font = '700 21px "Microsoft YaHei UI", "Segoe UI", sans-serif';
  ctx.fillText('ApexDesk · PC 排位战报', 134, 111);

  // Origin pill (top right)
  ctx.font = '600 17px "Microsoft YaHei UI", "Segoe UI", sans-serif';
  const badgeText = report.origin_badge;
  const badgeW = ctx.measureText(badgeText).width + 36;
  const badgeX = SHARE_PNG_WIDTH - 82 - badgeW;
  drawRoundedRect(ctx, badgeX, 82, badgeW, 38, 19);
  ctx.fillStyle =
    badgeText === '离线样本'
      ? 'rgba(96, 165, 250, 0.18)'
      : badgeText === '用户手动导入'
        ? 'rgba(245, 185, 66, 0.18)'
        : 'rgba(45, 212, 191, 0.18)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#f1f4fa';
  ctx.fillText(badgeText, badgeX + 18, 107);

  // Divider line
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.fillRect(82, 142, SHARE_PNG_WIDTH - 164, 1);

  // Player display label + rank shield
  drawCanvasRankShield(ctx, 124, 218, rankTheme.primary, rankTheme.secondary);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 44px "Microsoft YaHei UI", "Segoe UI", sans-serif';
  const fittedPlayer = truncateForCanvas(ctx, report.player_label, 760);
  ctx.fillText(fittedPlayer, 184, 214);

  ctx.fillStyle = rankTheme.secondary;
  ctx.font = '600 23px "Microsoft YaHei UI", "Segoe UI", sans-serif';
  ctx.fillText(`${report.rank_label}  ·  ${report.window_label}`, 184, 254);

  // 4 polished KPI panels
  const isNeg = report.net_rp_label.startsWith('−') || report.net_rp_label.startsWith('-');
  const isPos = report.net_rp_label.startsWith('+');
  const tiles = [
    {
      label: '已记录净 RP',
      value: report.net_rp_label,
      color: isPos ? '#2dd4bf' : isNeg ? '#fb7155' : '#f1f4fa',
      accent: isPos ? '#2dd4bf' : isNeg ? '#fb7155' : '#64748b',
      sub: report.window_label,
    },
    {
      label: '最高已知伤害',
      value: report.max_damage_label,
      color: '#f1f4fa',
      accent: '#38bdf8',
      sub: `平均 ${report.avg_damage_label}`,
    },
    {
      label: '伤害记录覆盖',
      value: report.damage_coverage_label,
      color: '#60a5fa',
      accent: '#60a5fa',
      sub: '仅计含独立 Damage 对局',
    },
    {
      label: '已记录击杀',
      value: report.kills_label,
      color: '#f1f4fa',
      accent: rankTheme.primary,
      sub: '不含未记录局推算',
    },
  ];

  const tileW = 244;
  const tileH = 196;
  const gap = 20;
  const startX = 82;
  const startY = 304;

  tiles.forEach((tile, i) => {
    const x = startX + i * (tileW + gap);
    drawRoundedRect(ctx, x, startY, tileW, tileH, 12);
    ctx.fillStyle = '#1b2131';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Top accent bar inside tile
    ctx.fillStyle = tile.accent;
    ctx.fillRect(x + 18, startY + 2, 46, 3);

    ctx.fillStyle = '#a4aec4';
    ctx.font = '600 17px "Microsoft YaHei UI", "Segoe UI", sans-serif';
    ctx.fillText(tile.label, x + 20, startY + 42);

    // Dynamic font sizing so large numbers (>10,000) never truncate
    let fontSize = 36;
    ctx.font = `700 ${fontSize}px "Cascadia Mono", "Consolas", "Microsoft YaHei UI", monospace`;
    while (ctx.measureText(tile.value).width > tileW - 36 && fontSize > 18) {
      fontSize -= 2;
      ctx.font = `700 ${fontSize}px "Cascadia Mono", "Consolas", "Microsoft YaHei UI", monospace`;
    }
    ctx.fillStyle = tile.color;
    ctx.fillText(tile.value, x + 20, startY + 114);

    ctx.fillStyle = '#758099';
    ctx.font = '500 15px "Microsoft YaHei UI", "Segoe UI", sans-serif';
    ctx.fillText(truncateForCanvas(ctx, tile.sub, tileW - 36), x + 20, startY + 164);
  });

  // Footer disclaimer (privacy & coverage boundary)
  ctx.fillStyle = '#758099';
  ctx.font = '500 16px "Microsoft YaHei UI", "Segoe UI", sans-serif';
  ctx.fillText(report.disclaimer, 82, 578);
}
