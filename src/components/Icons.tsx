import { useId } from 'react';

export function BrandMark() {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const bgId = `bm-bg-${uid}`;
  const rimId = `bm-rim-${uid}`;
  const glowId = `bm-glow-${uid}`;
  const sheenId = `bm-sheen-${uid}`;
  const crestLeftId = `bm-cl-${uid}`;
  const crestRightId = `bm-cr-${uid}`;
  const jadeId = `bm-jade-${uid}`;
  const jadeAuraId = `bm-jaura-${uid}`;

  return (
    <svg
      className="brand-mark"
      viewBox="0 0 36 36"
      fill="none"
      shapeRendering="geometricPrecision"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="4" y1="2" x2="32" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1e273c" />
          <stop offset="52%" stopColor="#121826" />
          <stop offset="100%" stopColor="#090d16" />
        </linearGradient>
        <linearGradient id={rimId} x1="2" y1="2" x2="34" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ff6b78" stopOpacity="0.82" />
          <stop offset="42%" stopColor="#ff3b47" stopOpacity="0.44" />
          <stop offset="76%" stopColor="#3b4968" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#10e5b5" stopOpacity="0.42" />
        </linearGradient>
        <radialGradient id={glowId} cx="50%" cy="46%" r="48%">
          <stop offset="0%" stopColor="#ff3b47" stopOpacity="0.28" />
          <stop offset="65%" stopColor="#ff3b47" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#ff3b47" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={sheenId} x1="18" y1="2" x2="18" y2="18" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.11" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={crestLeftId} x1="9" y1="7" x2="18" y2="27" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ff7a84" />
          <stop offset="48%" stopColor="#ff3b47" />
          <stop offset="100%" stopColor="#d61e30" />
        </linearGradient>
        <linearGradient id={crestRightId} x1="18" y1="7" x2="28" y2="27" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ff4c58" />
          <stop offset="55%" stopColor="#dc2032" />
          <stop offset="100%" stopColor="#9c1222" />
        </linearGradient>
        <linearGradient id={jadeId} x1="13" y1="25" x2="23" y2="25" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#66ffe8" />
          <stop offset="50%" stopColor="#10e5b5" />
          <stop offset="100%" stopColor="#07b590" />
        </linearGradient>
        <radialGradient id={jadeAuraId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#10e5b5" stopOpacity="0.42" />
          <stop offset="65%" stopColor="#10e5b5" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#10e5b5" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Sculpted dark carbon rounded badge with metallic bevel border */}
      <rect
        x="1.25"
        y="1.25"
        width="33.5"
        height="33.5"
        rx="9"
        fill={`url(#${bgId})`}
        stroke={`url(#${rimId})`}
        strokeWidth="1.25"
      />

      {/* Crisp inner bevel highlight & top specular sheen */}
      <rect
        x="2.65"
        y="2.65"
        width="30.7"
        height="30.7"
        rx="7.6"
        fill={`url(#${sheenId})`}
        stroke="#ffffff"
        strokeOpacity="0.085"
        strokeWidth="0.75"
      />

      {/* Ambient crimson core glow */}
      <ellipse cx="18" cy="17.5" rx="11.5" ry="10.5" fill={`url(#${glowId})`} />

      {/* Subtle shadow under A-crest */}
      <polygon
        points="18,7.2 29.2,27.2 23.6,27.2 18,15.8 12.4,27.2 6.8,27.2"
        fill="#05070c"
        fillOpacity="0.52"
      />

      {/* Sculpted metallic crimson A-crest (dual-facet 3D geometry) */}
      <polygon points="18,6 18,14.7 12.5,26.3 7.1,26.3" fill={`url(#${crestLeftId})`} />
      <polygon points="18,6 28.9,26.3 23.5,26.3 18,14.7" fill={`url(#${crestRightId})`} />

      {/* Crisp inner metallic highlight stroke along crest ridges */}
      <polyline
        points="8.8,25.6 18,7.4 27.2,25.6"
        fill="none"
        stroke="#ffd9dd"
        strokeOpacity="0.48"
        strokeWidth="0.75"
        strokeLinejoin="round"
      />
      <line
        x1="18"
        y1="6.4"
        x2="18"
        y2="14.5"
        stroke="#ffe8eb"
        strokeOpacity="0.38"
        strokeWidth="0.65"
      />

      {/* Jade telemetry bar + soft radial bloom */}
      <ellipse cx="18" cy="25.6" rx="7.6" ry="3.8" fill={`url(#${jadeAuraId})`} />
      <rect x="13.6" y="24.2" width="8.8" height="2.8" rx="1.4" fill={`url(#${jadeId})`} />
      <line
        x1="15.1"
        y1="24.9"
        x2="20.9"
        y2="24.9"
        stroke="#ffffff"
        strokeOpacity="0.5"
        strokeWidth="0.55"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      shapeRendering="geometricPrecision"
      aria-hidden="true"
    >
      <circle cx="10.75" cy="10.75" r="6.75" fill="currentColor" fillOpacity="0.12" />
      <path d="M8.1 8.4A3.8 3.8 0 0 1 11.4 7" strokeOpacity="0.45" strokeWidth="1.4" />
      <path d="M15.75 15.75L20.5 20.5" />
    </svg>
  );
}

export function TrophyIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      shapeRendering="geometricPrecision"
      aria-hidden="true"
    >
      <path
        d="M7 4H17V9.5C17 12.55 14.8 14.75 12 14.75C9.2 14.75 7 12.55 7 9.5V4Z"
        fill="currentColor"
        fillOpacity="0.12"
      />
      <path d="M7 6H4.25V8.4C4.25 10.25 5.45 11.55 7 11.85" />
      <path d="M17 6H19.75V8.4C19.75 10.25 18.55 11.55 17 11.85" />
      <path d="M12 14.75V18.25" />
      <path
        d="M8.75 20.25H15.25L14.4 18.25H9.6L8.75 20.25Z"
        fill="currentColor"
        fillOpacity="0.12"
      />
      <path d="M12 7.4L13.05 9.35L12 11.3L10.95 9.35Z" strokeOpacity="0.55" strokeWidth="1.3" />
    </svg>
  );
}

export function MapIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      shapeRendering="geometricPrecision"
      aria-hidden="true"
    >
      <polygon
        points="9,4 15,6.25 15,20 9,17.75"
        fill="currentColor"
        fillOpacity="0.14"
        stroke="none"
      />
      <path d="M3.25 6.25L9 4L15 6.25L20.75 4V17.75L15 20L9 17.75L3.25 20V6.25Z" />
      <path d="M9 4V17.75" />
      <path d="M15 6.25V20" />
    </svg>
  );
}

export function HistoryIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      shapeRendering="geometricPrecision"
      aria-hidden="true"
    >
      <circle cx="12.5" cy="12" r="7.75" fill="currentColor" fillOpacity="0.12" stroke="none" />
      <path d="M4.85 10.6A7.75 7.75 0 1 1 6.35 16.85" />
      <path d="M4.25 6.25V10.75H8.75" />
      <path d="M12.5 8V12.25L15.4 13.95" />
    </svg>
  );
}

export function SettingsIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      shapeRendering="geometricPrecision"
      aria-hidden="true"
    >
      <path
        d="M12.22 2.5h-.44a1.9 1.9 0 0 0-1.9 1.9v.17a1.9 1.9 0 0 1-.95 1.65l-.41.24a1.9 1.9 0 0 1-1.9 0l-.14-.08a1.9 1.9 0 0 0-2.6.7l-.21.36a1.9 1.9 0 0 0 .7 2.6l.14.09a1.9 1.9 0 0 1 .95 1.64v.48a1.9 1.9 0 0 1-.95 1.65l-.14.08a1.9 1.9 0 0 0-.7 2.6l.21.36a1.9 1.9 0 0 0 2.6.7l.14-.08a1.9 1.9 0 0 1 1.9 0l.41.24a1.9 1.9 0 0 1 .95 1.65v.17a1.9 1.9 0 0 0 1.9 1.9h.44a1.9 1.9 0 0 0 1.9-1.9v-.17a1.9 1.9 0 0 1 .95-1.65l.41-.24a1.9 1.9 0 0 1 1.9 0l.14.08a1.9 1.9 0 0 0 2.6-.7l.21-.36a1.9 1.9 0 0 0-.7-2.6l-.14-.08a1.9 1.9 0 0 1-.95-1.65v-.48a1.9 1.9 0 0 1 .95-1.64l.14-.09a1.9 1.9 0 0 0 .7-2.6l-.21-.36a1.9 1.9 0 0 0-2.6-.7l-.14.08a1.9 1.9 0 0 1-1.9 0l-.41-.24a1.9 1.9 0 0 1-.95-1.65V4.4a1.9 1.9 0 0 0-1.9-1.9Z"
        fill="currentColor"
        fillOpacity="0.12"
      />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function SquadIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      shapeRendering="geometricPrecision"
      aria-hidden="true"
    >
      <circle cx="9.25" cy="8.25" r="3.25" fill="currentColor" fillOpacity="0.13" />
      <path
        d="M3.25 19.25C3.25 16.05 5.85 13.75 9.25 13.75C12.65 13.75 15.25 16.05 15.25 19.25Z"
        fill="currentColor"
        fillOpacity="0.12"
        stroke="none"
      />
      <path d="M3.25 19.25C3.25 16.05 5.85 13.75 9.25 13.75C12.65 13.75 15.25 16.05 15.25 19.25" />
      <circle cx="16.85" cy="9.25" r="2.45" fill="currentColor" fillOpacity="0.1" />
      <path d="M16 14.25C18.55 14.6 20.5 16.45 20.75 19.25" />
    </svg>
  );
}

export function ServerIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      shapeRendering="geometricPrecision"
      aria-hidden="true"
    >
      <rect
        x="3.25"
        y="4"
        width="17.5"
        height="6.5"
        rx="2"
        fill="currentColor"
        fillOpacity="0.12"
      />
      <rect
        x="3.25"
        y="13.5"
        width="17.5"
        height="6.5"
        rx="2"
        fill="currentColor"
        fillOpacity="0.12"
      />
      <circle cx="7" cy="7.25" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="7" cy="16.75" r="1.1" fill="currentColor" stroke="none" />
      <path d="M11 7.25H17" />
      <path d="M11 16.75H17" />
    </svg>
  );
}
