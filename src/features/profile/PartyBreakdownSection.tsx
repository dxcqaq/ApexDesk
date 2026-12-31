import { memo } from 'react';

import { formatSignedRp, translateParty } from '../../api/legends';
import { formatSignedAvgRp, type NormalizedPartyItem } from './profileUtils';

export interface PartyBreakdownSectionProps {
  normalizedParty: NormalizedPartyItem[];
}

export const PartyBreakdownSection = memo(function PartyBreakdownSection({
  normalizedParty,
}: PartyBreakdownSectionProps) {
  if (normalizedParty.length === 0) return null;

  return (
    <>
      <div
        className="party-segmented-bar"
        role="img"
        aria-label={normalizedParty
          .map((item) => `${translateParty(item.stat.party)} ${item.pctLabel}`)
          .join('，')}
      >
        {normalizedParty.map(({ stat, kind, pctLabel, widthPct }) =>
          widthPct > 0 ? (
            <div
              key={`seg-${stat.party}`}
              className={`party-seg ${kind}`}
              style={{ width: `${widthPct}%` }}
              title={`${translateParty(stat.party)} · ${stat.games} 局 · ${pctLabel}`}
            />
          ) : null,
        )}
      </div>

      <div className="party-breakdown-list">
        {normalizedParty.map(({ stat, kind, pctLabel }) => (
          <div key={`row-${stat.party}`} className="party-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <span className={`party-dot ${kind}`} aria-hidden="true" />
              <span style={{ fontWeight: 500, color: 'var(--text-primary)' }} title={stat.party}>
                {translateParty(stat.party)}
              </span>
              <span className="tabular" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {stat.games} 局
              </span>
            </div>

            <span
              className="num-display tabular"
              style={{ fontSize: 13.5, color: 'var(--text-secondary)', textAlign: 'right' }}
            >
              {pctLabel}
            </span>

            <div style={{ textAlign: 'right', flexShrink: 0 }}>
              <div
                className={`num-display tabular ${
                  stat.net_rp > 0 ? 'rp-positive' : stat.net_rp < 0 ? 'rp-negative' : ''
                }`}
                style={{ fontSize: 13.5 }}
              >
                {formatSignedRp(stat.net_rp)}
              </div>
              <div className="tabular" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                均 {formatSignedAvgRp(stat.avg_rp)}
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
});
