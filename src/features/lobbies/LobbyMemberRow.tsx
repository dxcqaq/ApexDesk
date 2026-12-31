import { memo } from 'react';

import { formatLegendName, formatThousands } from '../../api/legends';
import type { LobbyMember, Platform } from '../../api/types';
import { LegendAvatar } from '../../components/LegendAvatar';

export interface LobbyMemberRowProps {
  member: LobbyMember;
  platform: Platform;
  isMatched?: boolean;
  onSelect: (name: string, platform: Platform, profileSlug?: string | null) => void;
}

export const LobbyMemberRow = memo(function LobbyMemberRow({
  member,
  platform,
  isMatched = false,
  onSelect,
}: LobbyMemberRowProps) {
  return (
    <button
      type="button"
      className={`teammate-row${isMatched ? ' matched' : ''}`}
      onClick={() => onSelect(member.name, platform, member.profile_slug)}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          minWidth: 0,
          flex: '1 1 auto',
        }}
      >
        <LegendAvatar legend={member.legend} size={28} />
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            gap: 7,
            minWidth: 0,
            flex: '1 1 auto',
          }}
        >
          {member.ladder_pos !== null && (
            <span
              className="num-display"
              style={{
                fontSize: 12,
                color: 'var(--pred-gold)',
                flexShrink: 0,
              }}
            >
              #{member.ladder_pos}
            </span>
          )}
          <span
            style={{
              fontWeight: 500,
              fontSize: 13.5,
              color: 'var(--text-primary)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={member.name}
          >
            {member.name}
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexShrink: 0 }}>
        <span
          style={{
            fontSize: 12,
            color: 'var(--text-muted)',
            whiteSpace: 'nowrap',
          }}
        >
          {formatLegendName(member.legend)}
        </span>
        <span
          className="num-display"
          style={{
            fontSize: 13.5,
            color: 'var(--text-secondary)',
            minWidth: 74,
            textAlign: 'right',
          }}
        >
          {formatThousands(member.rp)} RP
        </span>
      </div>
    </button>
  );
});
