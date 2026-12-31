import { memo, useId, useMemo, type CSSProperties } from 'react';
import { SafeImage } from './SafeImage';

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

const OFFICIAL_RANK_ASSET_BASE = 'https://api.mozambiquehe.re/assets/ranks';

const ARABIC_TO_ROMAN: Record<string, 'I' | 'II' | 'III' | 'IV'> = {
  '1': 'I',
  '2': 'II',
  '3': 'III',
  '4': 'IV',
};

const ROMAN_TO_ARABIC: Record<string, number> = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
};

const ROMAN_DIVISION_RE = /(?:^|[^#\dA-Za-z])(IV|III|II|I)(?=$|[^\dA-Za-z])/i;
const ARABIC_DIVISION_RE = /(?:^|[^#\dA-Za-z])([1-4])(?=$|[^\dA-Za-z])/;
const UNSAFE_SVG_ID_RE = /[^a-zA-Z0-9_-]/g;

function parseRankDivision(raw: string): 'I' | 'II' | 'III' | 'IV' | null {
  const romanMatch = raw.match(ROMAN_DIVISION_RE);
  if (romanMatch?.[1]) {
    return romanMatch[1].toUpperCase() as 'I' | 'II' | 'III' | 'IV';
  }
  const arabicMatch = raw.match(ARABIC_DIVISION_RE);
  if (arabicMatch?.[1]) {
    return ARABIC_TO_ROMAN[arabicMatch[1]] ?? null;
  }
  return null;
}

export function resolveRankTheme(rank: string | null | undefined): RankVisualTheme {
  const raw = (rank ?? '').trim();
  const lower = raw.toLowerCase();
  const division = parseRankDivision(raw);

  if (raw.includes('猎杀') || lower.includes('predator')) {
    return {
      tier: 'predator',
      division: null,
      primary: '#e63946',
      secondary: '#fda4af',
      glow: 'rgba(230, 57, 70, 0.28)',
      border: 'rgba(230, 57, 70, 0.48)',
      bgSoft: 'rgba(230, 57, 70, 0.14)',
    };
  }
  if (raw.includes('大师') || lower.includes('master')) {
    return {
      tier: 'master',
      division: null,
      primary: '#b975fc',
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
      primary: '#5b9cf6',
      secondary: '#dbeafe',
      glow: 'rgba(59, 130, 246, 0.25)',
      border: 'rgba(96, 165, 250, 0.48)',
      bgSoft: 'rgba(59, 130, 246, 0.13)',
    };
  }
  if (raw.includes('白金') || raw.includes('铂金') || lower.includes('platinum')) {
    return {
      tier: 'platinum',
      division,
      primary: '#22d3ee',
      secondary: '#cffafe',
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
      secondary: '#fef3c7',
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
      secondary: '#f8fafc',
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
      secondary: '#ffedd5',
      glow: 'rgba(217, 138, 84, 0.22)',
      border: 'rgba(217, 138, 84, 0.44)',
      bgSoft: 'rgba(217, 138, 84, 0.11)',
    };
  }
  if (raw.includes('菜鸟') || raw.includes('新秀') || lower.includes('rookie')) {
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

/**
 * Resolves the official Apex Legends in-game rank PNG icon URL hosted on
 * `https://api.mozambiquehe.re/assets/ranks/` for any localized or English rank label.
 */
export function resolveOfficialRankImgUrl(rank: string | null | undefined): string | null {
  const raw = (rank ?? '').trim();
  if (!raw || raw === '未记录' || raw === '段位未记录') {
    return null;
  }

  const theme = resolveRankTheme(raw);
  if (theme.tier === 'predator') {
    return `${OFFICIAL_RANK_ASSET_BASE}/apexpredator1.png`;
  }
  if (theme.tier === 'master') {
    return `${OFFICIAL_RANK_ASSET_BASE}/master1.png`;
  }
  if (theme.tier === 'unranked') {
    return `${OFFICIAL_RANK_ASSET_BASE}/unranked4.png`;
  }

  const divNum = theme.division ? (ROMAN_TO_ARABIC[theme.division] ?? 4) : 4;
  return `${OFFICIAL_RANK_ASSET_BASE}/${theme.tier}${divNum}.png`;
}

export interface RankPaletteExtras {
  deep: string;
  metallicMid: string;
  wingAccent: string;
  glint: string;
}

export const TIER_PALETTE: Record<RankTierKey, RankPaletteExtras> = {
  predator: {
    deep: '#5c0818',
    metallicMid: '#c81d34',
    wingAccent: '#fb7185',
    glint: '#ffe4e8',
  },
  master: {
    deep: '#3b0f6b',
    metallicMid: '#9333ea',
    wingAccent: '#d8b4fe',
    glint: '#f5ebff',
  },
  diamond: {
    deep: '#102c66',
    metallicMid: '#2563eb',
    wingAccent: '#93c5fd',
    glint: '#eff6ff',
  },
  platinum: {
    deep: '#0b4456',
    metallicMid: '#0891b2',
    wingAccent: '#67e8f9',
    glint: '#ecfeff',
  },
  gold: {
    deep: '#5f3a0a',
    metallicMid: '#d97706',
    wingAccent: '#fcd34d',
    glint: '#fffbeb',
  },
  silver: {
    deep: '#334155',
    metallicMid: '#94a3b8',
    wingAccent: '#e2e8f0',
    glint: '#ffffff',
  },
  bronze: {
    deep: '#542710',
    metallicMid: '#b45309',
    wingAccent: '#fdba74',
    glint: '#fff7ed',
  },
  rookie: {
    deep: '#232c3d',
    metallicMid: '#64748b',
    wingAccent: '#cbd5e1',
    glint: '#f1f5f9',
  },
  unranked: {
    deep: '#1b2230',
    metallicMid: '#475569',
    wingAccent: '#94a3b8',
    glint: '#e2e8f0',
  },
};

export interface RankEmblemProps {
  rank: string | null | undefined;
  imgUrl?: string | null;
  size?: number;
}

/**
 * Offline vector fallback crest used only when the official in-game rank PNG
 * cannot be loaded (e.g. offline mode or unrecorded rank).
 */
function RankEmblemFallbackSvg({ theme, size }: { theme: RankVisualTheme; size: number }) {
  const extra = TIER_PALETTE[theme.tier];
  const rawId = useId();
  const uid = useMemo(() => rawId.replace(UNSAFE_SVG_ID_RE, ''), [rawId]);

  const rimGrad = `re-rim-${uid}`;
  const rimInnerGrad = `re-rim-in-${uid}`;
  const plateGrad = `re-plate-${uid}`;
  const sheenGrad = `re-sheen-${uid}`;
  const coreLight = `re-cl-${uid}`;
  const coreDark = `re-cd-${uid}`;
  const wingLight = `re-wl-${uid}`;
  const wingDark = `re-wd-${uid}`;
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
        filter: `drop-shadow(0 5px 14px ${theme.glow}) drop-shadow(0 2px 5px rgba(0,0,0,0.62))`,
      }}
    >
      <defs>
        {/* Dual-tone brushed metallic outer bevel rim */}
        <linearGradient id={rimGrad} x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.96" />
          <stop offset="16%" stopColor={theme.secondary} />
          <stop offset="46%" stopColor={theme.primary} />
          <stop offset="76%" stopColor={extra.deep} />
          <stop offset="92%" stopColor={extra.metallicMid} />
          <stop offset="100%" stopColor={theme.secondary} stopOpacity="0.72" />
        </linearGradient>

        {/* Secondary crisp inner bevel accent */}
        <linearGradient id={rimInnerGrad} x1="14" y1="10" x2="50" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={extra.glint} stopOpacity="0.62" />
          <stop offset="42%" stopColor={theme.primary} stopOpacity="0.48" />
          <stop offset="100%" stopColor={extra.deep} stopOpacity="0.75" />
        </linearGradient>

        {/* Deeper obsidian titanium shield interior (#161922 -> #090a0f) */}
        <linearGradient id={plateGrad} x1="32" y1="5" x2="32" y2="59" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#161922" />
          <stop offset="52%" stopColor="#0f1118" />
          <stop offset="100%" stopColor="#090a0f" />
        </linearGradient>

        {/* Brushed diagonal metallic micro-sheen inside titanium cavity */}
        <linearGradient id={sheenGrad} x1="12" y1="10" x2="48" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.09" />
          <stop offset="40%" stopColor="#ffffff" stopOpacity="0.015" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.16" />
        </linearGradient>

        {/* Split-lit primary jewel/crest facet (light side) */}
        <linearGradient id={coreLight} x1="19" y1="11" x2="35" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.96" />
          <stop offset="22%" stopColor={theme.secondary} />
          <stop offset="68%" stopColor={theme.primary} />
          <stop offset="100%" stopColor={extra.metallicMid} />
        </linearGradient>

        {/* Split-lit primary jewel/crest facet (shaded metallic side) */}
        <linearGradient id={coreDark} x1="32" y1="13" x2="46" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={theme.primary} />
          <stop offset="54%" stopColor={extra.metallicMid} />
          <stop offset="100%" stopColor={extra.deep} />
        </linearGradient>

        <linearGradient id={wingLight} x1="4" y1="11" x2="22" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={theme.secondary} />
          <stop offset="52%" stopColor={theme.primary} />
          <stop offset="100%" stopColor={extra.deep} />
        </linearGradient>

        <linearGradient id={wingDark} x1="60" y1="11" x2="42" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={extra.wingAccent} />
          <stop offset="52%" stopColor={extra.metallicMid} />
          <stop offset="100%" stopColor={extra.deep} />
        </linearGradient>

        <radialGradient id={auraGrad} cx="50%" cy="42%" r="44%">
          <stop offset="0%" stopColor={theme.primary} stopOpacity="0.28" />
          <stop offset="64%" stopColor={theme.primary} stopOpacity="0.06" />
          <stop offset="100%" stopColor={theme.primary} stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Tier outer wing blades (Predator / Master / Diamond / Platinum) */}
      {theme.tier === 'predator' && (
        <g>
          {/* Razor-swept dual-facet ruby predator wing blades */}
          <polygon
            points="12,15.2 2.5,9.5 8,24 14.2,26"
            fill={`url(#${wingLight})`}
            stroke={theme.secondary}
            strokeOpacity="0.58"
            strokeWidth="0.65"
            strokeLinejoin="round"
          />
          <polygon points="12,15.2 2.5,9.5 11.4,19.2" fill="#ffffff" fillOpacity="0.22" />
          <polygon
            points="52,15.2 61.5,9.5 56,24 49.8,26"
            fill={`url(#${wingDark})`}
            stroke={theme.secondary}
            strokeOpacity="0.45"
            strokeWidth="0.65"
            strokeLinejoin="round"
          />
          <polygon points="10.2,27.2 4,30.5 11.2,40.2 16,37" fill={extra.metallicMid} fillOpacity="0.92" />
          <polygon points="53.8,27.2 60,30.5 52.8,40.2 48,37" fill={extra.deep} fillOpacity="0.95" />
          <polyline
            points="4.4,30.6 11,39.4"
            fill="none"
            stroke={extra.wingAccent}
            strokeOpacity="0.45"
            strokeWidth="0.65"
          />
          {/* Sculpted split crown finial */}
          <polygon points="32,1.6 32,7.2 27.2,9.2" fill={theme.secondary} />
          <polygon points="32,1.6 36.8,9.2 32,7.2" fill={theme.primary} />
        </g>
      )}

      {theme.tier === 'master' && (
        <g>
          {/* Swept regal amethyst wing blades */}
          <polygon
            points="13,17 4,12.5 9,26 15,28"
            fill={`url(#${wingLight})`}
            stroke={theme.secondary}
            strokeOpacity="0.52"
            strokeWidth="0.65"
            strokeLinejoin="round"
          />
          <polygon points="13,17 4,12.5 11.8,21.2" fill="#ffffff" fillOpacity="0.2" />
          <polygon
            points="51,17 60,12.5 55,26 49,28"
            fill={`url(#${wingDark})`}
            stroke={theme.secondary}
            strokeOpacity="0.42"
            strokeWidth="0.65"
            strokeLinejoin="round"
          />
          <polygon points="32,2.4 32,7.6 27.8,9.2" fill={theme.secondary} />
          <polygon points="32,2.4 36.2,9.2 32,7.6" fill={theme.primary} />
        </g>
      )}

      {(theme.tier === 'diamond' || theme.tier === 'platinum') && (
        <g>
          <polygon
            points="12,17.8 5.5,15.5 9,27 14.2,28"
            fill={`url(#${wingLight})`}
            stroke={theme.secondary}
            strokeOpacity="0.42"
            strokeWidth="0.55"
          />
          <polygon
            points="52,17.8 58.5,15.5 55,27 49.8,28"
            fill={`url(#${wingDark})`}
            stroke={theme.secondary}
            strokeOpacity="0.34"
            strokeWidth="0.55"
          />
        </g>
      )}

      {/* Outer armored beveled obsidian-titanium shield */}
      <polygon
        points="32,5 54,14.5 50.5,43.5 32,59 13.5,43.5 10,14.5"
        fill={`url(#${plateGrad})`}
        stroke={`url(#${rimGrad})`}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />

      {/* Crisp upper-left brushed specular bevel on outer titanium rim */}
      <polyline
        points="10.8,14.9 32,5.6 53.2,14.9"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.42"
        strokeWidth="0.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Dark recessed shadow groove inside outer rim */}
      <polygon
        points="32,7.8 51.4,16.2 48.2,42.2 32,56 15.8,42.2 12.6,16.2"
        fill="none"
        stroke="#05060a"
        strokeOpacity="0.72"
        strokeWidth="0.9"
        strokeLinejoin="round"
      />

      {/* Recessed inner obsidian cavity with subtle diagonal sheen + tier aura */}
      <polygon
        points="32,10.2 49,17.8 46.2,41.2 32,53.2 17.8,41.2 15,17.8"
        fill={`url(#${sheenGrad})`}
      />
      <polygon
        points="32,10.2 49,17.8 46.2,41.2 32,53.2 17.8,41.2 15,17.8"
        fill={`url(#${auraGrad})`}
        stroke={`url(#${rimInnerGrad})`}
        strokeWidth="0.9"
        strokeLinejoin="round"
      />

      {/* Crisp upper inner chamfer micro-highlight */}
      <polyline
        points="15.6,18 32,10.7 48.4,18"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.34"
        strokeWidth="0.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Tier-distinct sculpted centerpiece crest */}
      {theme.tier === 'predator' ? (
        <g>
          {/* Split-facet crimson/ruby apex diamond */}
          <polygon points="32,13.2 32,46.4 20.5,28.5" fill={`url(#${coreLight})`} />
          <polygon points="32,13.2 43.5,28.5 32,46.4" fill={`url(#${coreDark})`} />
          {/* Upper crown specular facet */}
          <polygon points="32,13.2 26.8,24.8 20.5,28.5" fill="#ffffff" fillOpacity="0.16" />
          {/* Deep obsidian recessed mask */}
          <polygon points="32,20.2 37.6,28.5 32,37.8 26.4,28.5" fill="#09080e" fillOpacity="0.86" />
          {/* Cut ruby core jewel */}
          <polygon points="32,23.2 35.3,28.5 32,34.1 28.7,28.5" fill={theme.primary} />
          <polygon points="32,23.2 32,34.1 28.7,28.5" fill={theme.secondary} />
          <polygon points="32,23.2 35.3,28.5 32,28.5" fill="#ffffff" fillOpacity="0.62" />
          {/* Armored shoulder chevrons */}
          <polygon points="18,21.5 24.5,26.5 21.5,33 16,26" fill={extra.wingAccent} fillOpacity="0.86" />
          <polygon points="46,21.5 39.5,26.5 42.5,33 48,26" fill={extra.metallicMid} fillOpacity="0.9" />
          {/* Crisp crown edge micro-highlight */}
          <polyline
            points="21.2,28.5 32,14.2 42.8,28.5"
            fill="none"
            stroke={extra.glint}
            strokeOpacity="0.64"
            strokeWidth="0.75"
            strokeLinejoin="round"
          />
          <line
            x1="32"
            y1="14"
            x2="32"
            y2="20"
            stroke="#ffffff"
            strokeOpacity="0.46"
            strokeWidth="0.65"
          />
        </g>
      ) : theme.tier === 'master' ? (
        <g>
          {/* Regal multi-facet amethyst crystal crown */}
          <polygon points="32,13.4 32,46 21,29" fill={`url(#${coreLight})`} />
          <polygon points="32,13.4 43,29 32,46" fill={`url(#${coreDark})`} />
          <polygon points="32,13.4 27,25 21,29" fill="#ffffff" fillOpacity="0.18" />
          <polygon points="32,19.8 37.6,29 32,38.4 26.4,29" fill="#0d0917" fillOpacity="0.74" />
          <polygon points="32,22.8 35.4,29 32,35.2 28.6,29" fill={theme.primary} />
          <polygon points="32,22.8 32,35.2 28.6,29" fill={theme.secondary} />
          <polygon points="32,22.8 35.4,29 32,29" fill="#ffffff" fillOpacity="0.58" />
          {/* Dual amethyst wing accents */}
          <polygon points="18.5,22 24.5,27 21.5,33 16.5,26.5" fill={extra.wingAccent} fillOpacity="0.82" />
          <polygon points="45.5,22 39.5,27 42.5,33 47.5,26.5" fill={extra.metallicMid} fillOpacity="0.86" />
          <polyline
            points="21.4,29 32,14.4 42.6,29"
            fill="none"
            stroke={extra.glint}
            strokeOpacity="0.62"
            strokeWidth="0.75"
            strokeLinejoin="round"
          />
        </g>
      ) : theme.tier === 'diamond' || theme.tier === 'platinum' ? (
        <g>
          {/* Brilliant-cut sapphire / platinum faceted gem */}
          <polygon points="32,13.8 32,45.2 19.4,29" fill={`url(#${coreLight})`} />
          <polygon points="32,13.8 44.6,29 32,45.2" fill={`url(#${coreDark})`} />
          {/* Upper crown specular table & pavilion facets */}
          <polygon points="32,18.6 38.6,28.4 32,33.4 25.4,28.4" fill="#ffffff" fillOpacity="0.26" />
          <polygon points="32,18.6 32,28.4 25.4,28.4" fill="#ffffff" fillOpacity="0.22" />
          <polygon points="32,33.4 38.6,28.4 32,45.2" fill={extra.deep} fillOpacity="0.34" />
          <polyline
            points="19.8,29 32,24.4 44.2,29"
            fill="none"
            stroke="#ffffff"
            strokeOpacity="0.66"
            strokeWidth="0.95"
          />
          <line
            x1="32"
            y1="14.2"
            x2="32"
            y2="44.8"
            stroke="#ffffff"
            strokeOpacity="0.36"
            strokeWidth="0.75"
          />
          <polyline
            points="20.4,29 32,14.8 43.6,29"
            fill="none"
            stroke={extra.glint}
            strokeOpacity="0.54"
            strokeWidth="0.75"
          />
        </g>
      ) : theme.tier === 'gold' || theme.tier === 'silver' || theme.tier === 'bronze' ? (
        <g>
          {/* Sculpted dual-bevel armored chevron */}
          <polygon points="32,14.8 32,24.4 25.4,35.6 18.8,35.6" fill={`url(#${coreLight})`} />
          <polygon points="32,14.8 45.2,35.6 38.6,35.6 32,24.4" fill={`url(#${coreDark})`} />
          {/* Lower sub-chevron */}
          <polygon points="32,28.8 39.6,41 32,38.4 24.4,41" fill={extra.metallicMid} fillOpacity="0.94" />
          <polygon points="32,28.8 32,38.4 24.4,41" fill={theme.secondary} fillOpacity="0.65" />
          <polyline
            points="20.2,34.8 32,15.8 43.8,34.8"
            fill="none"
            stroke={extra.glint}
            strokeOpacity="0.54"
            strokeWidth="0.75"
            strokeLinejoin="round"
          />
        </g>
      ) : (
        <g>
          {/* Rookie / Unranked sleek obsidian-slate chevron */}
          <polygon points="32,17.8 32,26.6 26.4,36 20.8,36" fill={`url(#${coreLight})`} />
          <polygon points="32,17.8 43.2,36 37.6,36 32,26.6" fill={`url(#${coreDark})`} />
          <polygon points="32,31.4 36.5,38.5 32,42 27.5,38.5" fill={theme.primary} fillOpacity="0.85" />
        </g>
      )}

      {/* Faceted diamond division pips along bottom bevel */}
      {pipCount > 0 &&
        Array.from({ length: 4 }).map((_, i) => {
          const active = i < pipCount;
          const cx = 23 + i * 6;
          const cy = 49.5;
          const r = active ? 2.25 : 1.45;
          return (
            <g key={i}>
              <polygon
                points={`${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`}
                fill={active ? theme.secondary : 'rgba(255,255,255,0.09)'}
                stroke={active ? '#ffffff' : 'rgba(255,255,255,0.2)'}
                strokeOpacity={active ? 0.72 : 0.36}
                strokeWidth="0.5"
              />
              {active && (
                <polygon
                  points={`${cx},${cy - r} ${cx + r * 0.65},${cy - r * 0.1} ${cx},${cy} ${cx - r * 0.65},${cy - r * 0.1}`}
                  fill="#ffffff"
                  fillOpacity="0.55"
                />
              )}
            </g>
          );
        })}
    </svg>
  );
}

/**
 * Official Apex Legends in-game rank emblem (Predator skull-wings, Master, Diamond..Rookie PNG)
 * powered by `api.mozambiquehe.re/assets/ranks/`, with graceful offline vector fallback.
 */
export const RankEmblem = memo(function RankEmblem({
  rank,
  imgUrl,
  size = 48,
}: RankEmblemProps) {
  const theme = useMemo(() => resolveRankTheme(rank), [rank]);
  const normalizedImgUrl = imgUrl?.trim() || null;
  const derivedUrl = resolveOfficialRankImgUrl(rank);
  const primaryUrl = normalizedImgUrl || derivedUrl;
  const secondaryUrl =
    normalizedImgUrl && derivedUrl && normalizedImgUrl !== derivedUrl ? derivedUrl : undefined;

  const imgStyle = useMemo<CSSProperties>(
    () => ({
      width: size,
      height: size,
      objectFit: 'contain',
      flexShrink: 0,
      filter: 'drop-shadow(0 4px 12px rgba(0,0,0,0.45))',
    }),
    [size],
  );

  const fallbackNode = useMemo(
    () => <RankEmblemFallbackSvg theme={theme} size={size} />,
    [theme, size],
  );

  return (
    <SafeImage
      src={primaryUrl}
      fallbackSrc={secondaryUrl}
      alt=""
      style={imgStyle}
      fallback={fallbackNode}
    />
  );
});
