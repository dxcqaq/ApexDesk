import { memo, useMemo, useState } from 'react';

import type {
  OpenSourceTarget,
  Platform,
  RankedCard,
  ShareWindowMode,
  Snapshot,
} from '../../api/types';
import { ProfileAnalyticsTab } from './ProfileAnalyticsTab';
import { ProfileHero } from './ProfileHero';
import { ProfileLegendsTab } from './ProfileLegendsTab';
import { ProfileOverviewTab } from './ProfileOverviewTab';
import { buildCosmeticItems, buildNormalizedParty, type ProfileSubTab } from './profileUtils';

export interface ProfileViewProps {
  snapshot: Snapshot;
  windowMode: ShareWindowMode;
  onWindowModeChange: (mode: ShareWindowMode) => void;
  onSelectCard: (card: RankedCard) => void;
  onSelectTeammate: (name: string, platform: Platform, profileSlug?: string | null) => void;
  onRefresh: () => void;
  onBackToDashboard: () => void;
  onTryAlsNameLookup?: (displayName: string) => void;
  onOpenImport: () => void;
  onOpenShare: () => void;
  onOpenExternal: (
    target: OpenSourceTarget,
    identifier: string | null,
    platformOverride?: Platform,
  ) => void;
  onCopyText: (text: string, label: string) => void;
  isLoading: boolean;
}

export const ProfileView = memo(function ProfileView({
  snapshot,
  windowMode,
  onWindowModeChange,
  onSelectCard,
  onSelectTeammate,
  onRefresh,
  onBackToDashboard,
  onTryAlsNameLookup,
  onOpenImport,
  onOpenShare,
  onOpenExternal,
  onCopyText,
  isLoading,
}: ProfileViewProps) {
  const [activeSubTab, setActiveSubTab] = useState<ProfileSubTab>('overview');
  const [prevProfileKey, setPrevProfileKey] = useState(snapshot.player.profile_key);

  if (prevProfileKey !== snapshot.player.profile_key) {
    setPrevProfileKey(snapshot.player.profile_key);
    setActiveSubTab('overview');
  }

  const metrics = windowMode === 'recent5' ? snapshot.metrics : snapshot.metrics_all;
  const allCards = useMemo(
    () => (snapshot.history.state === 'recorded' ? snapshot.history.cards : []),
    [snapshot.history],
  );
  const visibleCards = useMemo(
    () => (windowMode === 'recent5' ? allCards.slice(0, 5) : allCards),
    [allCards, windowMode],
  );

  const allLegends = useMemo(() => snapshot.all_legends ?? [], [snapshot.all_legends]);
  const partyBreakdown = useMemo(() => snapshot.party_breakdown ?? [], [snapshot.party_breakdown]);
  const normalizedParty = useMemo(() => buildNormalizedParty(partyBreakdown), [partyBreakdown]);
  const totalPartyGames = useMemo(
    () => partyBreakdown.reduce((acc, p) => acc + p.games, 0),
    [partyBreakdown],
  );
  const cosmeticItems = useMemo(() => buildCosmeticItems(snapshot.cosmetics), [snapshot.cosmetics]);

  const liveSquad = snapshot.live_squad ?? null;
  const analyticsCount =
    (snapshot.grind_sessions?.length ?? 0) +
    (snapshot.ranked_legends?.length ?? 0) +
    (snapshot.split_finishes?.length ?? 0) +
    (snapshot.account_badges?.length ?? 0) +
    (snapshot.legend_badges?.length ?? 0) +
    cosmeticItems.length;

  return (
    <div className="profile-shell">
      <ProfileHero
        snapshot={snapshot}
        hasVisibleCards={visibleCards.length > 0}
        onRefresh={onRefresh}
        onBackToDashboard={onBackToDashboard}
        onTryAlsNameLookup={onTryAlsNameLookup}
        onOpenImport={onOpenImport}
        onOpenShare={onOpenShare}
        onOpenExternal={onOpenExternal}
        onCopyText={onCopyText}
        isLoading={isLoading}
      />

      {/* ====== Clean Underline Sub-Tabs ====== */}
      <div className="profile-subtabs" role="tablist" aria-label="玩家档案子视图">
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'overview'}
          className={`profile-subtab ${activeSubTab === 'overview' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('overview')}
        >
          <span>总览与对局</span>
          {liveSquad && <span className="dot dot-ok" role="img" aria-label="正在对局" />}
          {allCards.length > 0 && (
            <span className="tabular" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              {allCards.length}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'analytics'}
          className={`profile-subtab ${activeSubTab === 'analytics' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('analytics')}
        >
          <span>上分与徽章</span>
          {analyticsCount > 0 && (
            <span className="tabular" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              {analyticsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'legends'}
          className={`profile-subtab ${activeSubTab === 'legends' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('legends')}
        >
          <span>全英雄画廊</span>
          {allLegends.length > 0 && (
            <span className="tabular" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              {allLegends.length}
            </span>
          )}
        </button>
      </div>

      {activeSubTab === 'overview' && (
        <ProfileOverviewTab
          snapshot={snapshot}
          windowMode={windowMode}
          metrics={metrics}
          allCardsCount={allCards.length}
          visibleCards={visibleCards}
          normalizedParty={normalizedParty}
          totalPartyGames={totalPartyGames}
          onWindowModeChange={onWindowModeChange}
          onSelectCard={onSelectCard}
          onSelectTeammate={onSelectTeammate}
          onOpenImport={onOpenImport}
          onOpenExternal={onOpenExternal}
        />
      )}

      {activeSubTab === 'analytics' && (
        <ProfileAnalyticsTab
          snapshot={snapshot}
          normalizedParty={normalizedParty}
          totalPartyGames={totalPartyGames}
          cosmeticItems={cosmeticItems}
          onTryAlsNameLookup={onTryAlsNameLookup}
        />
      )}

      {activeSubTab === 'legends' && (
        <ProfileLegendsTab
          snapshot={snapshot}
          allLegends={allLegends}
          onTryAlsNameLookup={onTryAlsNameLookup}
        />
      )}
    </div>
  );
});
