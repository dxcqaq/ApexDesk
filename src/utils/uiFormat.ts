export function rankColor(rank: number): string {
  if (rank === 1) return '#fde047';
  if (rank === 2) return '#e2e8f0';
  if (rank === 3) return '#fdba74';
  return 'var(--text-muted)';
}

export function presenceDotClass(
  presenceState?: string | null,
): 'dot-ok' | 'dot-partial' | 'dot-muted' {
  if (presenceState === 'in_match') return 'dot-ok';
  if (presenceState === 'in_lobby') return 'dot-partial';
  return 'dot-muted';
}
