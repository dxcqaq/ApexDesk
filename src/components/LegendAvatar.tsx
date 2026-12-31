import { useId } from 'react';
import { formatLegendName } from '../api/legends';

type LegendClass = 'assault' | 'skirmisher' | 'recon' | 'support' | 'controller' | 'unknown';

export interface LegendMeta {
  key: string;
  cls: LegendClass;
  classZh: string;
  accent: string;
  accentSoft: string;
  code: string;
}

const CLASS_STYLE: Record<LegendClass, { zh: string; accent: string; soft: string }> = {
  assault: { zh: '突击', accent: '#f05a4d', soft: 'rgba(240, 90, 77, 0.16)' },
  skirmisher: { zh: '游击', accent: '#2dd4bf', soft: 'rgba(45, 212, 191, 0.15)' },
  recon: { zh: '侦察', accent: '#f5b942', soft: 'rgba(245, 185, 66, 0.16)' },
  support: { zh: '支援', accent: '#38bdf8', soft: 'rgba(56, 189, 248, 0.16)' },
  controller: { zh: '控制', accent: '#818cf8', soft: 'rgba(129, 140, 248, 0.16)' },
  unknown: { zh: '未知', accent: '#94a3b8', soft: 'rgba(148, 163, 184, 0.14)' },
};

const LEGEND_CLASS_MAP: Record<string, { cls: LegendClass; code: string }> = {
  ash: { cls: 'assault', code: 'ASH' },
  ballistic: { cls: 'assault', code: 'BAL' },
  bangalore: { cls: 'assault', code: 'BNG' },
  fuse: { cls: 'assault', code: 'FUS' },
  'mad maggie': { cls: 'assault', code: 'MAG' },
  alter: { cls: 'skirmisher', code: 'ALT' },
  horizon: { cls: 'skirmisher', code: 'HRZ' },
  octane: { cls: 'skirmisher', code: 'OCT' },
  pathfinder: { cls: 'skirmisher', code: 'PTH' },
  revenant: { cls: 'skirmisher', code: 'REV' },
  valkyrie: { cls: 'skirmisher', code: 'VLK' },
  wraith: { cls: 'skirmisher', code: 'WRT' },
  bloodhound: { cls: 'recon', code: 'BLD' },
  crypto: { cls: 'recon', code: 'CRP' },
  seer: { cls: 'recon', code: 'SER' },
  sparrow: { cls: 'recon', code: 'SPW' },
  vantage: { cls: 'recon', code: 'VNT' },
  conduit: { cls: 'support', code: 'CND' },
  gibraltar: { cls: 'support', code: 'GIB' },
  lifeline: { cls: 'support', code: 'LFL' },
  loba: { cls: 'support', code: 'LOB' },
  mirage: { cls: 'support', code: 'MRG' },
  newcastle: { cls: 'support', code: 'NWC' },
  catalyst: { cls: 'controller', code: 'CAT' },
  caustic: { cls: 'controller', code: 'CST' },
  rampart: { cls: 'controller', code: 'RMP' },
  wattson: { cls: 'controller', code: 'WTS' },
};

const ZH_TO_EN_LEGEND: Record<string, string> = {
  变幻: 'alter',
  艾许: 'ash',
  弹道: 'ballistic',
  班加罗尔: 'bangalore',
  寻血猎犬: 'bloodhound',
  卡特莉丝: 'catalyst',
  侵蚀: 'caustic',
  导线管: 'conduit',
  密客: 'crypto',
  暴雷: 'fuse',
  直布罗陀: 'gibraltar',
  地平线: 'horizon',
  命脉: 'lifeline',
  罗芭: 'loba',
  疯玛吉: 'mad maggie',
  幻象: 'mirage',
  纽卡斯尔: 'newcastle',
  动力小子: 'octane',
  探路者: 'pathfinder',
  兰伯特: 'rampart',
  亡灵: 'revenant',
  希尔: 'seer',
  麻雀: 'sparrow',
  瓦尔基里: 'valkyrie',
  万蒂奇: 'vantage',
  沃特森: 'wattson',
  恶灵: 'wraith',
};

export function resolveLegendMeta(raw: string | null | undefined): LegendMeta {
  const trimmed = (raw ?? '').trim();
  const lower = trimmed.toLowerCase();
  const key = LEGEND_CLASS_MAP[lower] ? lower : (ZH_TO_EN_LEGEND[trimmed] ?? lower);
  const entry = LEGEND_CLASS_MAP[key];
  const cls: LegendClass = entry?.cls ?? 'unknown';
  const style = CLASS_STYLE[cls];
  const fallbackCode = key ? key.slice(0, 3).toUpperCase() : '—';
  return {
    key,
    cls,
    classZh: style.zh,
    accent: style.accent,
    accentSoft: style.soft,
    code: entry?.code ?? fallbackCode,
  };
}

function renderLegendSilhouette(meta: LegendMeta) {
  const c = meta.accent;
  switch (meta.key) {
    case 'bangalore':
      return (
        <g stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" strokeOpacity="0.34">
          <path d="M12 33 L24 11 L36 33" />
          <path d="M17 33 L24 20 L31 33" />
        </g>
      );
    case 'horizon':
      return (
        <g stroke={c} strokeWidth="1.45" fill="none" strokeOpacity="0.36">
          <ellipse cx="24" cy="24" rx="16" ry="6.8" transform="rotate(-24 24 24)" />
          <circle cx="24" cy="24" r="5.5" />
        </g>
      );
    case 'valkyrie':
      return (
        <g stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" strokeOpacity="0.36">
          <path d="M8 17 L24 27 L40 17" />
          <path d="M12 29 L24 36 L36 29" />
        </g>
      );
    case 'catalyst':
      return (
        <g stroke={c} strokeWidth="1.5" strokeLinejoin="round" fill="none" strokeOpacity="0.36">
          <polygon points="24,8 37,24 24,40 11,24" />
          <polygon points="24,15 31,24 24,33 17,24" />
        </g>
      );
    case 'conduit':
      return (
        <g stroke={c} strokeWidth="1.65" strokeLinejoin="round" fill="none" strokeOpacity="0.36">
          <path d="M27 9 L16 25 H25 L21 39 L33 22 H24 Z" />
        </g>
      );
    case 'ash':
      return (
        <g stroke={c} strokeWidth="1.6" strokeLinecap="round" fill="none" strokeOpacity="0.36">
          <path d="M11 36 L37 12" />
          <path d="M11 12 L37 36" strokeOpacity="0.22" />
        </g>
      );
    case 'seer':
      return (
        <g stroke={c} strokeWidth="1.45" fill="none" strokeOpacity="0.36">
          <polygon points="24,9 39,24 24,39 9,24" />
          <circle cx="24" cy="24" r="5" />
        </g>
      );
    case 'sparrow':
      return (
        <g stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" strokeOpacity="0.36">
          <path d="M12 35 L36 13" />
          <path d="M26 13 H36 V23" />
          <path d="M13 21 Q24 24 27 35" strokeOpacity="0.25" />
        </g>
      );
    case 'pathfinder':
      return (
        <g stroke={c} strokeWidth="1.45" strokeLinecap="round" fill="none" strokeOpacity="0.36">
          <circle cx="24" cy="24" r="11.5" />
          <path d="M24 8 V14.5 M24 33.5 V40 M8 24 H14.5 M33.5 24 H40" />
        </g>
      );
    case 'wraith':
      return (
        <g stroke={c} strokeWidth="1.45" strokeLinecap="round" fill="none" strokeOpacity="0.36">
          <circle cx="24" cy="24" r="12.5" strokeDasharray="16 5" />
          <circle cx="24" cy="24" r="7" strokeOpacity="0.24" />
        </g>
      );
    case 'octane':
      return (
        <g stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" strokeOpacity="0.36">
          <path d="M10 30 L21 15 L26 23 L38 14" />
          <path d="M14 35 L25 22 L30 29 L38 22" strokeOpacity="0.24" />
        </g>
      );
    case 'bloodhound':
      return (
        <g stroke={c} strokeWidth="1.45" strokeLinecap="round" fill="none" strokeOpacity="0.36">
          <circle cx="24" cy="24" r="12" />
          <path d="M12 24 H36 M24 12 V36" strokeOpacity="0.26" />
          <circle cx="24" cy="24" r="4" />
        </g>
      );
    case 'lifeline':
      return (
        <g stroke={c} strokeWidth="2.1" strokeLinecap="round" fill="none" strokeOpacity="0.32">
          <path d="M24 11 V37 M11 24 H37" />
        </g>
      );
    case 'wattson':
      return (
        <g stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" strokeOpacity="0.36">
          <polyline points="10,27 17,27 21,15 27,33 31,21 38,21" />
        </g>
      );
    default:
      if (meta.cls === 'assault') {
        return <path d="M12 34 L24 12 L36 34" fill="none" stroke={c} strokeWidth="1.5" strokeOpacity="0.28" />;
      }
      if (meta.cls === 'skirmisher') {
        return (
          <circle
            cx="24"
            cy="24"
            r="13.5"
            fill="none"
            stroke={c}
            strokeWidth="1.45"
            strokeDasharray="5 4"
            strokeOpacity="0.3"
          />
        );
      }
      if (meta.cls === 'recon') {
        return <polygon points="24,9 39,24 24,39 9,24" fill="none" stroke={c} strokeWidth="1.45" strokeOpacity="0.3" />;
      }
      if (meta.cls === 'support') {
        return <path d="M24 11 V37 M11 24 H37" stroke={c} strokeWidth="2.2" strokeLinecap="round" strokeOpacity="0.26" />;
      }
      if (meta.cls === 'controller') {
        return (
          <polygon
            points="24,10 36,17 36,31 24,38 12,31 12,17"
            fill="none"
            stroke={c}
            strokeWidth="1.45"
            strokeOpacity="0.3"
          />
        );
      }
      return null;
  }
}

export interface LegendAvatarProps {
  legend: string | null | undefined;
  size?: number;
  showCode?: boolean;
}

/**
 * Chamfered high-DPI tactical monogram fallback badge for Apex legends.
 * Multi-stop carbon surface, subtle tactical micro-grid, angled top-accent slash & crisp display typography.
 */
export function LegendAvatar({ legend, size = 34, showCode = false }: LegendAvatarProps) {
  const meta = resolveLegendMeta(legend);
  const zh = formatLegendName(legend ?? null);
  const initial = zh !== '未记录' ? zh.slice(0, 1) : '?';
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  const clipId = `la-clip-${uid}`;
  const bgId = `la-bg-${uid}`;
  const rimId = `la-rim-${uid}`;
  const glowId = `la-glow-${uid}`;
  const slashId = `la-slash-${uid}`;
  const gridId = `la-grid-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      shapeRendering="geometricPrecision"
      aria-hidden="true"
      style={{
        flexShrink: 0,
        filter: 'drop-shadow(0 3px 8px rgba(0, 0, 0, 0.42))',
      }}
    >
      <defs>
        <clipPath id={clipId}>
          <polygon points="10,2 46,2 46,38 38,46 2,46 2,10" />
        </clipPath>

        <linearGradient id={bgId} x1="4" y1="2" x2="44" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1e273c" />
          <stop offset="52%" stopColor="#121827" />
          <stop offset="100%" stopColor="#0a0e18" />
        </linearGradient>

        <linearGradient id={rimId} x1="2" y1="2" x2="46" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={meta.accent} stopOpacity="0.96" />
          <stop offset="48%" stopColor={meta.accent} stopOpacity="0.52" />
          <stop offset="100%" stopColor="#2c3852" stopOpacity="0.88" />
        </linearGradient>

        <radialGradient id={glowId} cx="22%" cy="18%" r="72%">
          <stop offset="0%" stopColor={meta.accent} stopOpacity="0.24" />
          <stop offset="65%" stopColor={meta.accent} stopOpacity="0.04" />
          <stop offset="100%" stopColor={meta.accent} stopOpacity="0" />
        </radialGradient>

        <linearGradient id={slashId} x1="2" y1="2" x2="20" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={meta.accent} stopOpacity="0.68" />
          <stop offset="100%" stopColor={meta.accent} stopOpacity="0.14" />
        </linearGradient>

        <pattern id={gridId} width="6" height="6" patternUnits="userSpaceOnUse">
          <path d="M 6 0 L 0 0 0 6" fill="none" stroke="#ffffff" strokeOpacity="0.055" strokeWidth="0.6" />
        </pattern>
      </defs>

      {/* Clipped interior: carbon gradient + tactical micro-grid + accent glow + slashes */}
      <g clipPath={`url(#${clipId})`}>
        <rect x="0" y="0" width="48" height="48" fill={`url(#${bgId})`} />
        <rect x="0" y="0" width="48" height="48" fill={`url(#${gridId})`} />
        <rect x="0" y="0" width="48" height="48" fill={`url(#${glowId})`} />

        {/* Crisp angled top-left accent slash */}
        <polygon points="2,10 10,2 19,2 2,19" fill={`url(#${slashId})`} />
        <line
          x1="10.5"
          y1="2.75"
          x2="28"
          y2="2.75"
          stroke={meta.accent}
          strokeOpacity="0.82"
          strokeWidth="1.5"
        />

        {/* Bottom-right tactical corner wedge */}
        <polygon points="37,46 46,37 46,46" fill={meta.accent} fillOpacity="0.52" />

        {/* Legend-specific tactical silhouette */}
        {renderLegendSilhouette(meta)}
      </g>

      {/* Inner hairline specular bevel */}
      <polygon
        points="10.6,3.4 44.6,3.4 44.6,37.4 37.4,44.6 3.4,44.6 3.4,10.6"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.1"
        strokeWidth="0.75"
      />

      {/* Outer chamfered metallic border */}
      <polygon
        points="10,2 46,2 46,38 38,46 2,46 2,10"
        fill="none"
        stroke={`url(#${rimId})`}
        strokeWidth="1.65"
        strokeLinejoin="round"
      />

      {/* Crisp foreground typography with dark halo for high legibility */}
      <text
        x="24"
        y={showCode ? '23.5' : '29.5'}
        textAnchor="middle"
        fill="#f8fafc"
        stroke="#0a0e18"
        strokeWidth="2.6"
        strokeLinejoin="round"
        paintOrder="stroke"
        fontSize={showCode ? '15.5' : '18.5'}
        fontWeight="700"
        fontFamily='"Bahnschrift", "Segoe UI Variable Display", "Segoe UI Variable", "Microsoft YaHei UI", "Segoe UI", sans-serif'
      >
        {initial}
      </text>

      {showCode && (
        <g>
          <rect
            x="11"
            y="29.5"
            width="26"
            height="11.5"
            rx="3"
            fill="#090d16"
            fillOpacity="0.78"
            stroke={meta.accent}
            strokeOpacity="0.35"
            strokeWidth="0.65"
          />
          <text
            x="24"
            y="38"
            textAnchor="middle"
            fill={meta.accent}
            fontSize="8.8"
            fontWeight="700"
            fontFamily='"Bahnschrift", "Segoe UI Variable", "Cascadia Mono", "Consolas", sans-serif'
            letterSpacing="0.9"
          >
            {meta.code}
          </text>
        </g>
      )}
    </svg>
  );
}
