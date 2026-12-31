import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';

import { tauriApi, type ApexDeskApi } from './api/client';
import type {
  ApiKeyStatus,
  AppError,
  AppSettings,
  CachedSnapshotSummary,
  ClearScope,
  LeaderboardPage,
  LiveLobbiesSnapshot,
  LookupKind,
  MapRotationSnapshot,
  OpenSourceTarget,
  Platform,
  PredatorCapSnapshot,
  ProviderHealth,
  RankedCard,
  RecentQueryEntry,
  ShareWindowMode,
  Snapshot,
  StorageStatus,
} from './api/types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MatchDrawer } from './components/MatchDrawer';
import { Sidebar, type NavTab } from './components/Sidebar';
import { DashboardView } from './features/dashboard/DashboardView';
import { HistoryView } from './features/history/HistoryView';
import { ImportModal } from './features/import/ImportModal';
import { ProfileView } from './features/profile/ProfileView';
import { LookupErrorCard } from './features/search/LookupErrorCard';
import { PURE_DIGITS_RE } from './features/search/searchUtils';
import { TopSearchBar, type TopSearchBarHandle } from './features/search/TopSearchBar';
import { SettingsView } from './features/settings/SettingsView';
import { usePlayerLookup } from './hooks/usePlayerLookup';

const ShareModal = lazy(() =>
  import('./features/share/ShareModal').then((m) => ({ default: m.ShareModal })),
);
const ProviderHealthModal = lazy(() =>
  import('./components/ProviderHealthModal').then((m) => ({ default: m.ProviderHealthModal })),
);
const LeaderboardView = lazy(() =>
  import('./features/leaderboard/LeaderboardView').then((m) => ({ default: m.LeaderboardView })),
);
const LobbiesView = lazy(() =>
  import('./features/lobbies/LobbiesView').then((m) => ({ default: m.LobbiesView })),
);
const RotationView = lazy(() =>
  import('./features/rotation/RotationView').then((m) => ({ default: m.RotationView })),
);

const MODAL_DIALOG_SELECTOR = '[role="dialog"][aria-modal="true"]';
const VIEW_SUSPENSE_FALLBACK = (
  <div className="banner" role="status" aria-live="polite">
    <span>正在加载视图…</span>
  </div>
);

export interface AppProps {
  api?: ApexDeskApi;
  nowProvider?: () => number;
}

export function App({ api = tauriApi, nowProvider }: AppProps) {
  const [activeTab, setActiveTab] = useState<NavTab>('search');
  const [platform, setPlatform] = useState<Platform>('PC');
  const [kind, setKind] = useState<LookupKind>('ea_name');
  const [isPureDigitsInNameMode, setIsPureDigitsInNameMode] = useState(false);
  const [windowMode, setWindowMode] = useState<ShareWindowMode>('recent5');

  const [predatorCap, setPredatorCap] = useState<PredatorCapSnapshot | null>(null);
  const [dashRotations, setDashRotations] = useState<MapRotationSnapshot[]>([]);
  const [topLeaderboard, setTopLeaderboard] = useState<LeaderboardPage | null>(null);
  const [liveLobbies, setLiveLobbies] = useState<LiveLobbiesSnapshot | null>(null);
  const [loadingDash, setLoadingDash] = useState(false);

  const [apiKeyStatus, setApiKeyStatus] = useState<ApiKeyStatus | null>(null);
  const [recentQueries, setRecentQueries] = useState<RecentQueryEntry[]>([]);
  const [cachedSnapshots, setCachedSnapshots] = useState<CachedSnapshotSummary[]>([]);
  const [providerHealth, setProviderHealth] = useState<ProviderHealth[]>([]);
  const [storageStatus, setStorageStatus] = useState<StorageStatus | null>(null);
  const [settings, setSettings] = useState<AppSettings>({
    record_recent_queries: true,
    default_anonymous_share: true,
  });

  const [selectedCard, setSelectedCard] = useState<RankedCard | null>(null);
  const [healthOpen, setHealthOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const dashSeqRef = useRef(0);
  const searchBarRef = useRef<TopSearchBarHandle | null>(null);
  const platformRef = useRef<Platform>(platform);
  platformRef.current = platform;

  const notify = useCallback((msg: string) => setToast(msg), []);
  const dismissToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const refreshLocalLists = useCallback(async () => {
    try {
      const [rec, cached] = await Promise.all([api.listRecent(), api.listCachedSnapshots()]);
      setRecentQueries(rec);
      setCachedSnapshots(cached);
    } catch {
      // Handled gracefully
    }
  }, [api]);

  const refreshProviderHealth = useCallback(() => {
    api.getProviderHealth().then(setProviderHealth).catch(() => {});
  }, [api]);

  const refreshDashboard = useCallback(
    async (force = false) => {
      const seq = ++dashSeqRef.current;
      setLoadingDash(true);
      const [capR, rotR, lbR, lobR] = await Promise.allSettled([
        api.getPredatorCap(force),
        api.getAllRotations(force),
        api.getLeaderboard('PC', 1, force),
        api.getLiveLobbies('PC', force),
      ]);
      if (dashSeqRef.current !== seq) return;
      if (capR.status === 'fulfilled') setPredatorCap(capR.value);
      if (rotR.status === 'fulfilled') setDashRotations(rotR.value);
      if (lbR.status === 'fulfilled') setTopLeaderboard(lbR.value);
      if (lobR.status === 'fulfilled') setLiveLobbies(lobR.value);
      setLoadingDash(false);
    },
    [api],
  );

  const handleActivateSearchTab = useCallback(() => setActiveTab('search'), []);
  const handleLookupStart = useCallback(() => {
    setActiveTab('search');
    setSelectedCard(null);
    setShareOpen(false);
  }, []);
  const handleLookupSuccess = useCallback(() => {
    setWindowMode('recent5');
    void refreshLocalLists();
    refreshProviderHealth();
  }, [refreshLocalLists, refreshProviderHealth]);
  const handleCachedLoaded = useCallback(() => {
    setActiveTab('search');
    setWindowMode('recent5');
  }, []);

  const lookup = usePlayerLookup({
    api,
    platformRef,
    searchBarRef,
    onActivateSearchTab: handleActivateSearchTab,
    onLookupStart: handleLookupStart,
    onLookupSuccess: handleLookupSuccess,
    onCachedLoaded: handleCachedLoaded,
    onRefreshProviderHealth: refreshProviderHealth,
    onNotify: notify,
  });

  // Initial load: local state + live dashboard telemetry
  useEffect(() => {
    let active = true;
    Promise.allSettled([
      api.getApiKeyStatus(),
      api.listRecent(),
      api.listCachedSnapshots(),
      api.getSettings(),
      api.getProviderHealth(),
      api.getStorageStatus(),
    ]).then(([keyR, recR, snapR, setR, healthR, storeR]) => {
      if (!active) return;
      if (keyR.status === 'fulfilled') setApiKeyStatus(keyR.value);
      if (recR.status === 'fulfilled') setRecentQueries(recR.value);
      if (snapR.status === 'fulfilled') setCachedSnapshots(snapR.value);
      if (setR.status === 'fulfilled') setSettings(setR.value);
      if (healthR.status === 'fulfilled') setProviderHealth(healthR.value);
      if (storeR.status === 'fulfilled') setStorageStatus(storeR.value);
    });
    void refreshDashboard(false);
    return () => {
      active = false;
      dashSeqRef.current += 1;
    };
  }, [api, refreshDashboard]);

  // Global keyboard shortcuts guarded against any open modal/dialog (including ConfirmDialog)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (searchBarRef.current?.isDropdownOpen()) {
          searchBarRef.current.closeDropdown();
          return;
        }
        if (lookup.isLoadingRef.current && !document.querySelector(MODAL_DIALOG_SELECTOR)) {
          lookup.cancelInFlight();
          return;
        }
      }
      if (
        e.key === '/' &&
        !document.querySelector(MODAL_DIALOG_SELECTOR) &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement) &&
        !(e.target instanceof HTMLSelectElement)
      ) {
        e.preventDefault();
        searchBarRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lookup.cancelInFlight, lookup.isLoadingRef]);

  const handleSelectTab = useCallback(
    (tab: NavTab) => {
      setActiveTab(tab);
      if (tab === 'history') void refreshLocalLists();
    },
    [refreshLocalLists],
  );
  const handleGoLeaderboard = useCallback(() => setActiveTab('leaderboard'), []);
  const handleGoLobbies = useCallback(() => setActiveTab('lobbies'), []);
  const handleGoRotation = useCallback(() => setActiveTab('rotation'), []);
  const handleGoSettings = useCallback(() => setActiveTab('settings'), []);
  const handleSwitchToUidKind = useCallback(() => setKind('als_profile_key'), []);
  const handleOpenImport = useCallback(() => setImportOpen(true), []);
  const handleCloseImport = useCallback(() => setImportOpen(false), []);
  const handleOpenShare = useCallback(() => setShareOpen(true), []);
  const handleCloseShare = useCallback(() => setShareOpen(false), []);
  const handleOpenHealth = useCallback(() => setHealthOpen(true), []);
  const handleCloseHealth = useCallback(() => setHealthOpen(false), []);
  const handleCloseMatchDrawer = useCallback(() => setSelectedCard(null), []);
  const handleForceRefreshDashboard = useCallback(() => {
    void refreshDashboard(true);
  }, [refreshDashboard]);

  const handleOpenExternal = useCallback(
    async (
      target: OpenSourceTarget,
      identifier: string | null = null,
      platformOverride?: Platform,
    ) => {
      const targetPlatform =
        platformOverride ?? lookup.snapshotRef.current?.player.platform ?? platformRef.current;
      try {
        await api.openSource({ target, platform: targetPlatform, identifier });
      } catch (e) {
        notify((e as AppError).message || '无法打开外部链接。');
      }
    },
    [api, lookup.snapshotRef, notify],
  );
  const handleOpenProfileExternal = useCallback(
    (target: OpenSourceTarget, id: string | null, platformOverride?: Platform) =>
      void handleOpenExternal(target, id, platformOverride),
    [handleOpenExternal],
  );
  const handleOpenLookupErrorExternal = useCallback(
    (target: OpenSourceTarget, id: string | null) =>
      void handleOpenExternal(
        target,
        id,
        lookup.lastLookupRef.current?.platform ?? platformRef.current,
      ),
    [handleOpenExternal, lookup.lastLookupRef],
  );
  const handleOpenLobbiesExternal = useCallback(
    () => void handleOpenExternal('apex_ranked_lobbies', null),
    [handleOpenExternal],
  );
  const handleOpenTargetExternal = useCallback(
    (target: OpenSourceTarget) => void handleOpenExternal(target, null),
    [handleOpenExternal],
  );
  const handleOpenApiPortal = useCallback(
    () => void handleOpenExternal('als_api_portal', null),
    [handleOpenExternal],
  );
  const handleCopyText = useCallback(
    (text: string, label: string) => {
      api
        .copyToClipboard(text)
        .then(() => notify(`已复制${label}。`))
        .catch((e) => notify((e as AppError).message || '复制失败。'));
    },
    [api, notify],
  );

  const handleRemoveRecent = useCallback(
    async (id: string) => {
      try {
        setRecentQueries(await api.removeRecent(id));
      } catch (e) {
        notify((e as AppError).message || '删除最近记录失败。');
      }
    },
    [api, notify],
  );
  const handleUpdateSettings = useCallback(
    async (next: AppSettings) => {
      try {
        setSettings(await api.updateSettings(next));
        notify('设置已保存。');
      } catch (e) {
        notify((e as AppError).message || '保存设置失败。');
      }
    },
    [api, notify],
  );
  const handleSaveApiKey = useCallback(
    async (rawKey: string): Promise<boolean> => {
      try {
        const status = await api.saveApiKey(rawKey);
        setApiKeyStatus(status);
        refreshProviderHealth();
        notify(`本机 API Key 已保存（${status.masked_hint ?? '已生效'}），正在刷新在线总览。`);
        void refreshDashboard(true);
        return true;
      } catch (e) {
        notify((e as AppError).message || '保存 API Key 失败。');
        return false;
      }
    },
    [api, refreshProviderHealth, notify, refreshDashboard],
  );
  const handleClearApiKey = useCallback(async () => {
    try {
      setApiKeyStatus(await api.clearApiKey());
      refreshProviderHealth();
      notify('已移除本机保存的 API Key。');
    } catch (e) {
      notify((e as AppError).message || '移除 API Key 失败。');
    }
  }, [api, refreshProviderHealth, notify]);
  const handleClearData = useCallback(
    async (scope: ClearScope) => {
      try {
        const res = await api.clearLocalData(scope);
        await refreshLocalLists();
        if (scope === 'all' || scope === 'manual_imports') {
          lookup.setSnapshot((prev) =>
            scope === 'all' || prev?.namespace === 'manual_import' ? null : prev,
          );
        }
        notify(`已清除 ${res.deleted_recent} 条最近查询与 ${res.deleted_snapshots} 份本地缓存。`);
      } catch (e) {
        notify((e as AppError).message || '清除数据失败。');
      }
    },
    [api, refreshLocalLists, lookup.setSnapshot, notify],
  );
  const handleImported = useCallback(
    (imported: Snapshot) => {
      lookup.applyImportedSnapshot(imported);
      setActiveTab('search');
      setWindowMode('recent5');
      void refreshLocalLists();
      notify(`已保存“${imported.player.display_name}”的手动导入快照。`);
    },
    [lookup.applyImportedSnapshot, refreshLocalLists, notify],
  );

  const { snapshot, lookupError } = lookup;

  return (
    <div className="app-shell">
      <Sidebar activeTab={activeTab} onSelectTab={handleSelectTab} />

      <div className="workspace">
        <TopSearchBar
          ref={searchBarRef}
          api={api}
          platform={platform}
          kind={kind}
          isLoading={lookup.isLoading}
          hasInputError={lookup.inputError !== null}
          apiKeyConfigured={Boolean(apiKeyStatus?.configured)}
          recentQueries={recentQueries}
          cachedSnapshots={cachedSnapshots}
          onPlatformChange={setPlatform}
          onKindChange={setKind}
          onPureDigitsModeChange={setIsPureDigitsInNameMode}
          onClearInputError={lookup.clearInputError}
          onSubmitLookup={lookup.handleSubmitLookup}
          onSelectLocalRecall={lookup.handleSelectLocalRecall}
          onSelectOnlineSuggestion={lookup.handleSelectSuggestion}
          onOpenHealth={handleOpenHealth}
        />

        <main className="main-scroll">
          {toast && (
            <div className="banner" role="status" aria-live="polite">
              <span>{toast}</span>
              <button type="button" className="btn btn-sm btn-ghost" onClick={dismissToast}>
                知道了
              </button>
            </div>
          )}

          {storageStatus?.degraded_in_memory && (
            <div className="banner banner-warn" role="alert">
              <span>本地历史数据库暂时不可用，已切换至内存模式并保留原文件。</span>
            </div>
          )}

          {lookup.inputError && (
            <div className="banner banner-error" role="alert">
              <span>{lookup.inputError}</span>
            </div>
          )}

          {isPureDigitsInNameMode && (
            <div className="banner">
              <span>检测到长串纯数字，点击切换按数字 UID 精准查询：</span>
              <button type="button" className="btn btn-sm btn-primary" onClick={handleSwitchToUidKind}>
                切换为数字 UID
              </button>
            </div>
          )}

          {lookup.isLoading && (
            <div className="banner" role="status" aria-live="polite">
              <span>{lookup.loadingLabel}</span>
              <button type="button" className="btn btn-sm" onClick={lookup.cancelInFlight}>
                取消 (Esc)
              </button>
            </div>
          )}

          <ErrorBoundary
            resetKey={`${activeTab}:${snapshot?.player.profile_key ?? ''}`}
            fallbackTitle="当前视图渲染异常"
          >
            {activeTab === 'search' && (
              <>
                {lookupError && (
                  <LookupErrorCard
                    error={lookupError}
                    query={lookup.lastLookup?.query ?? searchBarRef.current?.getQuery() ?? ''}
                    kind={lookup.lastLookup?.kind ?? kind}
                    onSelectCandidate={lookup.handleSelectCandidate}
                    onBackToDashboard={lookup.resetView}
                    onOpenExternal={handleOpenLookupErrorExternal}
                    onOpenImport={handleOpenImport}
                  />
                )}

                {snapshot ? (
                  <ProfileView
                    snapshot={snapshot}
                    windowMode={windowMode}
                    onWindowModeChange={setWindowMode}
                    onSelectCard={setSelectedCard}
                    onSelectTeammate={lookup.handleSelectPlayerName}
                    onBackToDashboard={lookup.resetView}
                    onRefresh={lookup.handleRefreshProfile}
                    onTryAlsNameLookup={lookup.handleTryAlsNameLookup}
                    onOpenImport={handleOpenImport}
                    onOpenShare={handleOpenShare}
                    onOpenExternal={handleOpenProfileExternal}
                    onCopyText={handleCopyText}
                    isLoading={lookup.isLoading}
                  />
                ) : (
                  !lookupError && (
                    <DashboardView
                      apiKeyStatus={apiKeyStatus}
                      predatorCap={predatorCap}
                      rotations={dashRotations}
                      topLeaderboard={topLeaderboard}
                      liveLobbies={liveLobbies}
                      recentQueries={recentQueries}
                      loadingDash={loadingDash}
                      nowProvider={nowProvider}
                      onRefreshDashboard={handleForceRefreshDashboard}
                      onSelectLeaderboardPlayer={lookup.handleSelectLeaderboardEntry}
                      onSelectPlayerName={lookup.handleSelectPlayerName}
                      onLookupUid={lookup.handleLookupUid}
                      onOpenRecent={lookup.handleOpenRecent}
                      onGoLeaderboard={handleGoLeaderboard}
                      onGoLobbies={handleGoLobbies}
                      onGoRotation={handleGoRotation}
                      onGoSettings={handleGoSettings}
                      onOpenImport={handleOpenImport}
                    />
                  )
                )}
              </>
            )}

            {activeTab === 'leaderboard' && (
              <Suspense fallback={VIEW_SUSPENSE_FALLBACK}>
                <LeaderboardView
                  api={api}
                  onSelectPlayer={lookup.handleSelectLeaderboardEntry}
                  onOpenExternal={handleOpenLobbiesExternal}
                />
              </Suspense>
            )}

            {activeTab === 'lobbies' && (
              <Suspense fallback={VIEW_SUSPENSE_FALLBACK}>
                <LobbiesView
                  api={api}
                  onSelectPlayerName={lookup.handleSelectPlayerName}
                  onOpenExternal={handleOpenLobbiesExternal}
                />
              </Suspense>
            )}

            {activeTab === 'rotation' && (
              <Suspense fallback={VIEW_SUSPENSE_FALLBACK}>
                <RotationView
                  api={api}
                  nowProvider={nowProvider}
                  onOpenExternal={handleOpenTargetExternal}
                />
              </Suspense>
            )}

            {activeTab === 'history' && (
              <HistoryView
                recent={recentQueries}
                cachedSnapshots={cachedSnapshots}
                onOpenRecent={lookup.handleOpenRecent}
                onRemoveRecent={handleRemoveRecent}
                onOpenCached={lookup.handleOpenCached}
                onOpenImport={handleOpenImport}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                settings={settings}
                apiKeyStatus={apiKeyStatus}
                storageStatus={storageStatus}
                onUpdateSettings={handleUpdateSettings}
                onSaveApiKey={handleSaveApiKey}
                onClearApiKey={handleClearApiKey}
                onClearData={handleClearData}
                onOpenApiPortal={handleOpenApiPortal}
              />
            )}
          </ErrorBoundary>
        </main>
      </div>

      {selectedCard && snapshot && (
        <MatchDrawer card={selectedCard} snapshot={snapshot} onClose={handleCloseMatchDrawer} />
      )}

      {healthOpen && (
        <Suspense fallback={null}>
          <ProviderHealthModal
            open={healthOpen}
            items={providerHealth}
            onClose={handleCloseHealth}
            onOpenExternal={handleOpenTargetExternal}
          />
        </Suspense>
      )}

      {importOpen && (
        <ImportModal
          open={importOpen}
          api={api}
          initialDisplayName={snapshot?.player.display_name ?? ''}
          initialProfileKey={
            snapshot && PURE_DIGITS_RE.test(snapshot.player.profile_key)
              ? snapshot.player.profile_key
              : ''
          }
          initialRank={snapshot?.rank ?? ''}
          initialCurrentRp={snapshot?.current_rp ?? null}
          onClose={handleCloseImport}
          onImported={handleImported}
        />
      )}

      {shareOpen && snapshot && (
        <Suspense fallback={null}>
          <ShareModal
            open={shareOpen}
            api={api}
            snapshot={snapshot}
            defaultAnonymous={settings.default_anonymous_share}
            windowMode={windowMode}
            onWindowModeChange={setWindowMode}
            onClose={handleCloseShare}
            onNotify={notify}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
