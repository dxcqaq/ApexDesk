import { useId } from 'react';

export type RankTierKey =
  | 'rookie'
  | 'bronze'
  | 'silver'
  | 'gold'
  | 'platinum'
  | 'diamond'
  | 'master'
  | 'predator'
  | 'unranked';

export interface RankVisualTheme {
  tier: RankTierKey;
  division: string | null;
  primary: string;
  secondary: string;
  glow: string;
  border: string;
  bgSoft: string;
}

export function resolveRankTheme(rank: string | null | undefined): RankVisualTheme {
  const raw = (rank ?? '').trim();
  const lower = raw.toLowerCase();

  let division: string | null = null;
  const divMatch = raw.match(/\b(IV|III|II|I)\b/);
  if (divMatch) {
    division = divMatch[1] ?? null;
  }

  if (raw.includes('猎杀') || lower.includes('predator')) {
    return {
      tier: 'predator',
      division: null,
      primary: '#f43f5e',
      secondary: '#fda4af',
      glow: 'rgba(244, 63, 94, 0.28)',
      border: 'rgba(244, 63, 94, 0.48)',
      bgSoft: 'rgba(244, 63, 94, 0.14)',
    };
  }
  if (raw.includes('大师') || lower.includes('master')) {
    return {
      tier: 'master',
      division: null,
      primary: '#c084fc',
      secondary: '#e9d5ff',
      glow: 'rgba(168, 85, 247, 0.26)',
      border: 'rgba(192, 132, 252, 0.48)',
      bgSoft: 'rgba(168, 85, 247, 0.13)',
    };
  }
  if (raw.includes('钻石') || lower.includes('diamond')) {
    return {
      tier: 'diamond',
      division,
      primary: '#60a5fa',
      secondary: '#bfdbfe',
      glow: 'rgba(59, 130, 246, 0.25)',
      border: 'rgba(96, 165, 250, 0.48)',
      bgSoft: 'rgba(59, 130, 246, 0.13)',
    };
  }
  if (raw.includes('白金') || lower.includes('platinum')) {
    return {
      tier: 'platinum',
      division,
      primary: '#22d3ee',
      secondary: '#a5f3fc',
      glow: 'rgba(34, 211, 238, 0.24)',
      border: 'rgba(34, 211, 238, 0.46)',
      bgSoft: 'rgba(34, 211, 238, 0.12)',
    };
  }
  if (raw.includes('黄金') || lower.includes('gold')) {
    return {
      tier: 'gold',
      division,
      primary: '#f5b942',
      secondary: '#fde68a',
      glow: 'rgba(245, 185, 66, 0.24)',
      border: 'rgba(245, 185, 66, 0.48)',
      bgSoft: 'rgba(245, 185, 66, 0.12)',
    };
  }
  if (raw.includes('白银') || lower.includes('silver')) {
    return {
      tier: 'silver',
      division,
      primary: '#cbd5e1',
      secondary: '#f1f5f9',
      glow: 'rgba(148, 163, 184, 0.22)',
      border: 'rgba(203, 213, 225, 0.42)',
      bgSoft: 'rgba(148, 163, 184, 0.11)',
    };
  }
  if (raw.includes('青铜') || lower.includes('bronze')) {
    return {
      tier: 'bronze',
      division,
      primary: '#d98a54',
      secondary: '#fed7aa',
      glow: 'rgba(217, 138, 84, 0.22)',
      border: 'rgba(217, 138, 84, 0.44)',
      bgSoft: 'rgba(217, 138, 84, 0.11)',
    };
  }
  if (raw.includes('菜鸟') || lower.includes('rookie')) {
    return {
      tier: 'rookie',
      division,
      primary: '#94a3b8',
      secondary: '#cbd5e1',
      glow: 'rgba(148, 163, 184, 0.16)',
      border: 'rgba(148, 163, 184, 0.36)',
      bgSoft: 'rgba(148, 163, 184, 0.09)',
    };
  }
  return {
    tier: 'unranked',
    division: null,
    primary: '#64748b',
    secondary: '#94a3b8',
    glow: 'rgba(100, 116, 139, 0.15)',
    border: 'rgba(100, 116, 139, 0.35)',
    bgSoft: 'rgba(100, 116, 139, 0.09)',
  };
}

interface RankPaletteExtras {
  deep: string;
  metallicMid: string;
  wingAccent: string;
}

const TIER_PALETTE: Record<RankTierKey, RankPaletteExtras> = {
  predator: { deep: '#6b0a1d', metallicMid: '#e11d48', wingAccent: '#fb7185' },
  master: { deep: '#451573', metallicMid: '#9333ea', wingAccent: '#d8b4fe' },
  diamond: { deep: '#173873', metallicMid: '#2563eb', wingAccent: '#93c5fd' },
  platinum: { deep: '#0e4a5c', metallicMid: '#0891b2', wingAccent: '#67e8f9' },
  gold: { deep: '#6b420c', metallicMid: '#d97706', wingAccent: '#fcd34d' },
  silver: { deep: '#334155', metallicMid: '#94a3b8', wingAccent: '#e2e8f0' },
  bronze: { deep: '#5c2c12', metallicMid: '#b45309', wingAccent: '#fdba74' },
  rookie: { deep: '#273244', metallicMid: '#64748b', wingAccent: '#cbd5e1' },
  unranked: { deep: '#1e2636', metallicMid: '#475569', wingAccent: '#94a3b8' },
};

export interface RankEmblemProps {
  rank: string | null | undefined;
  size?: number;
}

/**
 * High-DPI sculpted metallic SVG esports rank emblem.
 * Layered beveled geometry, metallic gradients, tier wings/chevrons & cut-diamond division pips.
 */
export function RankEmblem({ rank, size = 48 }: RankEmblemProps) {
  const theme = resolveRankTheme(rank);
  const extra = TIER_PALETTE[theme.tier];
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  const rimGrad = `re-rim-${uid}`;
  const plateGrad = `re-plate-${uid}`;
  const coreLight = `re-cl-${uid}`;
  const coreDark = `re-cd-${uid}`;
  const wingGrad = `re-wing-${uid}`;
  const auraGrad = `re-aura-${uid}`;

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

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      shapeRendering="geometricPrecision"
      aria-hidden="true"
      style={{
        flexShrink: 0,
        filter: `drop-shadow(0 4px 12px ${theme.glow}) drop-shadow(0 2px 4px rgba(0,0,0,0.55))`,
      }}
    >
      <defs>
        <linearGradient id={rimGrad} x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="18%" stopColor={theme.secondary} />
          <stop offset="52%" stopColor={theme.primary} />
          <stop offset="82%" stopColor={extra.deep} />
          <stop offset="100%" stopColor={theme.primary} stopOpacity="0.72" />
        </linearGradient>

        <linearGradient id={plateGrad} x1="32" y1="6" x2="32" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1f273b" />
          <stop offset="48%" stopColor="#121725" />
          <stop offset="100%" stopColor="#090c14" />
        </linearGradient>

        <linearGradient id={coreLight} x1="20" y1="12" x2="36" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="28%" stopColor={theme.secondary} />
          <stop offset="75%" stopColor={theme.primary} />
          <stop offset="100%" stopColor={extra.metallicMid} />
        </linearGradient>

        <linearGradient id={coreDark} x1="32" y1="14" x2="46" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={theme.primary} />
          <stop offset="60%" stopColor={extra.metallicMid} />
          <stop offset="100%" stopColor={extra.deep} />
        </linearGradient>

        <linearGradient id={wingGrad} x1="4" y1="14" x2="60" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={theme.secondary} />
          <stop offset="50%" stopColor={theme.primary} />
          <stop offset="100%" stopColor={extra.deep} />
        </linearGradient>

        <radialGradient id={auraGrad} cx="50%" cy="44%" r="44%">
          <stop offset="0%" stopColor={theme.primary} stopOpacity="0.34" />
          <stop offset="65%" stopColor={theme.primary} stopOpacity="0.08" />
          <stop offset="100%" stopColor={theme.primary} stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Tier outer wing blades (Predator / Master / Diamond / Platinum) */}
      {theme.tier === 'predator' && (
        <g>
          {/* Fierce swept double predator wing blades */}
          <polygon
            points="12,15 3,10 8,24 14,26"
            fill={`url(#${wingGrad})`}
            stroke={theme.secondary}
            strokeOpacity="0.55"
            strokeWidth="0.7"
          />
          <polygon
            points="52,15 61,10 56,24 50,26"
            fill={`url(#${wingGrad})`}
            stroke={theme.secondary}
            strokeOpacity="0.55"
            strokeWidth="0.7"
          />
          <polygon points="10,27 4,30 11,40 16,37" fill={extra.metallicMid} fillOpacity="0.9" />
          <polygon points="54,27 60,30 53,40 48,37" fill={extra.metallicMid} fillOpacity="0.9" />
          {/* Crown spike */}
          <polygon points="32,2 37,9 32,7 27,9" fill={theme.secondary} />
        </g>
      )}

      {theme.tier === 'master' && (
        <g>
          {/* Swept regal amethyst wings */}
          <polygon
            points="13,17 4,13 9,26 15,28"
            fill={`url(#${wingGrad})`}
            stroke={theme.secondary}
            strokeOpacity="0.5"
            strokeWidth="0.7"
          />
          <polygon
            points="51,17 60,13 55,26 49,28"
            fill={`url(#${wingGrad})`}
            stroke={theme.secondary}
            strokeOpacity="0.5"
            strokeWidth="0.7"
          />
          <polygon points="32,3 36,9 32,7.5 28,9" fill={theme.secondary} fillOpacity="0.92" />
        </g>
      )}

      {(theme.tier === 'diamond' || theme.tier === 'platinum') && (
        <g>
          <polygon points="12,18 6,16 9,27 14,28" fill={extra.metallicMid} fillOpacity="0.78" />
          <polygon points="52,18 58,16 55,27 50,28" fill={extra.metallicMid} fillOpacity="0.78" />
        </g>
      )}

      {/* Outer armored beveled shield */}
      <polygon
        points="32,5 54,14.5 50.5,43.5 32,59 13.5,43.5 10,14.5"
        fill={`url(#${plateGrad})`}
        stroke={`url(#${rimGrad})`}
        strokeWidth="2.5"
        strokeLinejoin="round"
      />

      {/* Recessed inner carbon bevel facet */}
      <polygon
        points="32,10.2 49,17.8 46.2,41.2 32,53.2 17.8,41.2 15,17.8"
        fill={`url(#${auraGrad})`}
        stroke={theme.border}
        strokeWidth="0.95"
        strokeLinejoin="round"
      />

      {/* Crisp upper-left specular inner edge highlight */}
      <polyline
        points="15.4,18 32,10.6 48.6,18"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.34"
        strokeWidth="0.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Tier-distinct centerpiece crest */}
      {theme.tier === 'predator' ? (
        <g>
          {/* Sculpted split-facet crimson apex diamond + fierce fangs */}
          <polygon points="32,13.5 32,46.5 20.5,28.5" fill={`url(#${coreLight})`} />
          <polygon points="32,13.5 43.5,28.5 32,46.5" fill={`url(#${coreDark})`} />
          {/* Dark recessed inner mask */}
          <polygon points="32,20.5 37.5,28.5 32,37.8 26.5,28.5" fill="#0d0a12" fillOpacity="0.76" />
          {/* Glowing ruby core */}
          <polygon points="32,23.5 35.2,28.5 32,34 28.8,28.5" fill={theme.secondary} />
          <polygon points="32,23.5 35.2,28.5 32,28.5" fill="#ffffff" fillOpacity="0.65" />
          {/* Side shoulder chevrons */}
          <polygon points="18,21.5 24.5,26.5 21.5,33 16,26" fill={extra.wingAccent} fillOpacity="0.85" />
          <polygon points="46,21.5 39.5,26.5 42.5,33 48,26" fill={theme.primary} fillOpacity="0.85" />
          {/* Crisp crown highlight */}
          <polyline
            points="21.5,28.5 32,14.5 42.5,28.5"
            fill="none"
            stroke="#ffe4e8"
            strokeOpacity="0.58"
            strokeWidth="0.8"
          />
        </g>
      ) : theme.tier === 'master' ? (
        <g>
          {/* Faceted crystal crown crest */}
          <polygon points="32,13.5 32,46 21,29" fill={`url(#${coreLight})`} />
          <polygon points="32,13.5 43,29 32,46" fill={`url(#${coreDark})`} />
          <polygon points="32,20 37.5,29 32,38.5 26.5,29" fill="#120d1f" fillOpacity="0.62" />
          <polygon points="32,23 35.5,29 32,35 28.5,29" fill={theme.secondary} />
          {/* Dual master wing accents */}
          <polygon points="18.5,22 24.5,27 21.5,33 16.5,26.5" fill={extra.wingAccent} fillOpacity="0.78" />
          <polygon points="45.5,22 39.5,27 42.5,33 47.5,26.5" fill={theme.primary} fillOpacity="0.78" />
          <polyline
            points="21.5,29 32,14.5 42.5,29"
            fill="none"
            stroke="#f5ebff"
            strokeOpacity="0.55"
            strokeWidth="0.8"
          />
        </g>
      ) : theme.tier === 'diamond' || theme.tier === 'platinum' ? (
        <g>
          {/* Multi-faceted cut gem crest */}
          <polygon points="32,14 32,45 19.5,29" fill={`url(#${coreLight})`} />
          <polygon points="32,14 44.5,29 32,45" fill={`url(#${coreDark})`} />
          {/* Crown table facet */}
          <polygon points="32,19 38.5,28.5 32,33.5 25.5,28.5" fill="#ffffff" fillOpacity="0.24" />
          <polyline
            points="19.8,29 32,24.5 44.2,29"
            fill="none"
            stroke="#ffffff"
            strokeOpacity="0.58"
            strokeWidth="1"
          />
          <line x1="32" y1="14.5" x2="32" y2="44.5" stroke="#ffffff" strokeOpacity="0.32" strokeWidth="0.85" />
          <polyline
            points="20.5,29 32,15 43.5,29"
            fill="none"
            stroke="#ffffff"
            strokeOpacity="0.45"
            strokeWidth="0.75"
          />
        </g>
      ) : theme.tier === 'gold' || theme.tier === 'silver' || theme.tier === 'bronze' ? (
        <g>
          {/* Sculpted dual-bevel armored chevron */}
          <polygon points="32,15 32,24.5 25.5,35.5 19,35.5" fill={`url(#${coreLight})`} />
          <polygon points="32,15 45,35.5 38.5,35.5 32,24.5" fill={`url(#${coreDark})`} />
          {/* Lower sub-chevron */}
          <polygon points="32,29 39.5,41 32,38.5 24.5,41" fill={theme.primary} fillOpacity="0.92" />
          <polygon points="32,29 32,38.5 24.5,41" fill={theme.secondary} fillOpacity="0.55" />
          <polyline
            points="20.5,34.8 32,16.2 43.5,34.8"
            fill="none"
            stroke="#ffffff"
            strokeOpacity="0.44"
            strokeWidth="0.8"
          />
        </g>
      ) : (
        <g>
          {/* Rookie / Unranked sleek tactical chevron */}
          <polygon points="32,18 43,36 37.5,36 32,26.8 26.5,36 21,36" fill={`url(#${coreLight})`} />
          <polygon points="32,31.5 36.5,38.5 32,42 27.5,38.5" fill={theme.primary} fillOpacity="0.8" />
        </g>
      )}

      {/* Faceted diamond division pips along bottom bevel */}
      {pipCount > 0 &&
        Array.from({ length: 4 }).map((_, i) => {
          const active = i < pipCount;
          const cx = 23 + i * 6;
          const cy = 49.5;
          const r = active ? 2.3 : 1.55;
          return (
            <polygon
              key={i}
              points={`${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`}
              fill={active ? theme.secondary : 'rgba(255,255,255,0.12)'}
              stroke={active ? '#ffffff' : 'rgba(255,255,255,0.22)'}
              strokeOpacity={active ? 0.65 : 0.4}
              strokeWidth="0.55"
            />
          );
        })}
    </svg>
  );
}
