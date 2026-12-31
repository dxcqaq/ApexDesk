interface LevelBadgeProps {
  level: number;
  prestige: number | null | undefined;
  size?: number;
}

/**
 * Original hexagonal metallic level & prestige crest inspired by ALS profile sidebar.
 */
export function LevelBadge({ level, prestige, size = 44 }: LevelBadgeProps) {
  const p = prestige ?? 0;
  const accent =
    p >= 3 ? '#f43f5e' : p === 2 ? '#c084fc' : p === 1 ? '#38bdf8' : '#f5b942';
  const soft =
    p >= 3
      ? 'rgba(244,63,94,0.16)'
      : p === 2
        ? 'rgba(192,132,252,0.16)'
        : p === 1
          ? 'rgba(56,189,248,0.16)'
          : 'rgba(245,185,66,0.15)';

  return (
    <svg width={size} height={size} viewBox="0 0 56 56" aria-hidden="true" style={{ flexShrink: 0 }}>
      <polygon
        points="28,3 50,15.5 50,40.5 28,53 6,40.5 6,15.5"
        fill="#141824"
        stroke={accent}
        strokeWidth="2.2"
      />
      <polygon
        points="28,8 45,18 45,38 28,48 11,38 11,18"
        fill={soft}
        stroke={accent}
        strokeOpacity="0.4"
        strokeWidth="1"
      />
      <text
        x="28"
        y="31"
        textAnchor="middle"
        fill="#f1f4fa"
        fontSize={level >= 100 ? '13' : '15'}
        fontWeight="700"
        fontFamily='"Cascadia Mono", "Consolas", monospace'
      >
        {level}
      </text>
      {p > 0 && (
        <text
          x="28"
          y="43"
          textAnchor="middle"
          fill={accent}
          fontSize="8.5"
          fontWeight="700"
          fontFamily='"Cascadia Mono", "Consolas", monospace'
        >
          P{p}
        </text>
      )}
    </svg>
  );
}
