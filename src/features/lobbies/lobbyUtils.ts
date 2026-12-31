import { formatLegendName } from '../../api/legends';
import type { LiveLobby, LobbyMember } from '../../api/types';

export interface GroupedLobbyMembers {
  squads: Array<{ group: number; members: LobbyMember[] }>;
  solos: LobbyMember[];
}

export interface GroupedLiveLobby {
  lobby: LiveLobby;
  grouped: GroupedLobbyMembers;
}

export function groupLobbyMembers(members: LobbyMember[]): GroupedLobbyMembers {
  const byGroup = new Map<number, LobbyMember[]>();
  const solos: LobbyMember[] = [];

  for (const m of members) {
    if (m.squad_group !== null && m.squad_group !== undefined) {
      const bucket = byGroup.get(m.squad_group);
      if (bucket) {
        bucket.push(m);
      } else {
        byGroup.set(m.squad_group, [m]);
      }
    } else {
      solos.push(m);
    }
  }

  const sortMembers = (list: LobbyMember[]) =>
    list.sort((a, b) => {
      const posA = a.ladder_pos ?? Number.MAX_SAFE_INTEGER;
      const posB = b.ladder_pos ?? Number.MAX_SAFE_INTEGER;
      if (posA !== posB) return posA - posB;
      return b.rp - a.rp;
    });

  const squads = [...byGroup.entries()]
    .sort(([gA], [gB]) => gA - gB)
    .map(([group, list]) => ({
      group,
      members: sortMembers(list),
    }));

  return {
    squads,
    solos: sortMembers(solos),
  };
}

export function compareLobbiesByIntensity(a: LiveLobby, b: LiveLobby): number {
  if (b.difficulty_heat !== a.difficulty_heat) {
    return b.difficulty_heat - a.difficulty_heat;
  }
  if (b.confirmed_stacks !== a.confirmed_stacks) {
    return b.confirmed_stacks - a.confirmed_stacks;
  }
  return b.pred_density - a.pred_density;
}

export function resolveLobbyHeat(heat: number): { label: string } {
  if (heat >= 4) {
    return { label: '极高强度' };
  }
  if (heat === 3) {
    return { label: '高强度' };
  }
  if (heat === 2) {
    return { label: '中强度' };
  }
  return { label: '常规对局' };
}

export function resolveHeatColor(heat: number): string {
  if (heat >= 4) return '#fca5a5';
  if (heat === 3) return 'var(--warn-amber)';
  if (heat === 2) return 'var(--info-blue)';
  return 'var(--text-muted)';
}

export function memberMatchesQuery(member: LobbyMember, q: string): boolean {
  if (!q) return false;
  return (
    member.name.toLowerCase().includes(q) ||
    (member.legend ?? '').toLowerCase().includes(q) ||
    formatLegendName(member.legend).toLowerCase().includes(q) ||
    (member.ladder_pos !== null && `#${member.ladder_pos}` === q)
  );
}
