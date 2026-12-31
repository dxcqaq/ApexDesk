import brandIconUrl from '../assets/brand-icon.png';

export function BrandMark() {
  return (
    <img
      src={brandIconUrl}
      alt=""
      aria-hidden="true"
      className="brand-mark"
      width={34}
      height={34}
      draggable={false}
    />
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
