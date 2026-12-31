import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';

import type { ApexDeskApi } from '../api/client';
import type {
  AppError,
  CachedSnapshotSummary,
  DataNamespace,
  LeaderboardEntry,
  LookupKind,
  Platform,
  PlayerCandidate,
  RecentQueryEntry,
  SearchSuggestion,
  Snapshot,
  SourceId,
} from '../api/types';
import {
  PURE_DIGITS_RE,
  validateClientInput,
  type LocalRecallItem,
} from '../features/search/searchUtils';
import type { TopSearchBarHandle } from '../features/search/TopSearchBar';

export interface LastLookupTarget {
  query: string;
  kind: LookupKind;
  platform: Platform;
}

interface LoadCachedParams {
  namespace: DataNamespace;
  source: SourceId;
  platform: Platform;
  profile_key: string;
  season: number | null;
  split: number | null;
}

interface LoadCachedOptions {
  tag: string;
  errorMessage: string;
  notFoundMessage?: string;
}

type LoadCachedOutcome = 'loaded' | 'not_found' | 'stale' | 'error';

export interface UsePlayerLookupOptions {
  api: ApexDeskApi;
  platformRef: MutableRefObject<Platform>;
  searchBarRef: MutableRefObject<TopSearchBarHandle | null>;
  onActivateSearchTab: () => void;
  onLookupStart: () => void;
  onLookupSuccess: () => void;
  onCachedLoaded: () => void;
  onRefreshProviderHealth: () => void;
  onNotify: (msg: string) => void;
}

export interface UsePlayerLookupResult {
  snapshot: Snapshot | null;
  snapshotRef: MutableRefObject<Snapshot | null>;
  setSnapshot: Dispatch<SetStateAction<Snapshot | null>>;
  lookupError: AppError | null;
  inputError: string | null;
  clearInputError: () => void;
  isLoading: boolean;
  isLoadingRef: MutableRefObject<boolean>;
  loadingLabel: string;
  lastLookup: LastLookupTarget | null;
  lastLookupRef: MutableRefObject<LastLookupTarget | null>;
  executeLookup: (
    targetQuery: string,
    targetKind: LookupKind,
    targetPlatform: Platform,
    refresh?: boolean,
  ) => Promise<void>;
  executeLeaderboardLookup: (
    profileSlug: string,
    displayName: string,
    targetPlatform: Platform,
    refresh?: boolean,
  ) => Promise<void>;
  handleSubmitLookup: (query: string, kind: LookupKind, platform: Platform) => void;
  handleSelectLeaderboardEntry: (entry: LeaderboardEntry) => void;
  handleSelectPlayerName: (
    name: string,
    targetPlatform?: Platform,
    profileSlug?: string | null,
  ) => void;
  handleOpenRecent: (entry: RecentQueryEntry) => Promise<void>;
  handleOpenCached: (summary: CachedSnapshotSummary) => Promise<void>;
  handleSelectLocalRecall: (item: LocalRecallItem) => void;
  handleSelectSuggestion: (suggestion: SearchSuggestion) => void;
  handleSelectCandidate: (candidate: PlayerCandidate) => Promise<void>;
  handleLookupUid: (uid: string, platform: Platform) => void;
  handleRefreshProfile: () => void;
  handleTryAlsNameLookup: (name: string) => void;
  cancelInFlight: () => void;
  resetView: () => void;
  applyImportedSnapshot: (imported: Snapshot) => void;
}

export function usePlayerLookup({
  api,
  platformRef,
  searchBarRef,
  onActivateSearchTab,
  onLookupStart,
  onLookupSuccess,
  onCachedLoaded,
  onRefreshProviderHealth,
  onNotify,
}: UsePlayerLookupOptions): UsePlayerLookupResult {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [lookupError, setLookupError] = useState<AppError | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState('');
  const [lastLookup, setLastLookup] = useState<LastLookupTarget | null>(null);

  const requestSeqRef = useRef(0);
  const activeRequestIdRef = useRef<string | null>(null);
  const inFlightKeyRef = useRef<string | null>(null);
  const snapshotRef = useRef<Snapshot | null>(snapshot);
  snapshotRef.current = snapshot;
  const lastLookupRef = useRef<LastLookupTarget | null>(lastLookup);
  lastLookupRef.current = lastLookup;
  const isLoadingRef = useRef(isLoading);
  isLoadingRef.current = isLoading;

  useEffect(() => {
    return () => {
      activeRequestIdRef.current = null;
      inFlightKeyRef.current = null;
    };
  }, []);

  const clearInputError = useCallback(() => setInputError(null), []);

  const invalidateInFlight = useCallback(() => {
    activeRequestIdRef.current = null;
    inFlightKeyRef.current = null;
    isLoadingRef.current = false;
    setIsLoading(false);
    setLoadingLabel('');
  }, []);

  const cancelInFlight = useCallback(() => {
    if (!isLoadingRef.current) return;
    invalidateInFlight();
    onNotify('已取消本次在线查询。');
  }, [invalidateInFlight, onNotify]);

  const resetView = useCallback(() => {
    invalidateInFlight();
    setSnapshot(null);
    setLookupError(null);
  }, [invalidateInFlight]);

  const applyImportedSnapshot = useCallback(
    (imported: Snapshot) => {
      invalidateInFlight();
      setSnapshot(imported);
      setLookupError(null);
    },
    [invalidateInFlight],
  );

  const executeLookup = useCallback(
    async (
      targetQuery: string,
      targetKind: LookupKind,
      targetPlatform: Platform,
      refresh = false,
    ) => {
      const validationErr = validateClientInput(targetQuery, targetKind);
      if (validationErr) {
        invalidateInFlight();
        setInputError(validationErr);
        return;
      }
      setInputError(null);

      const normalized = targetQuery.trim();
      const dedupKey = `live:${targetPlatform}:${targetKind}:${normalized.toLowerCase()}:${refresh}`;
      if (inFlightKeyRef.current === dedupKey) return;

      const seq = ++requestSeqRef.current;
      const reqId = `req-${seq}`;
      activeRequestIdRef.current = reqId;
      inFlightKeyRef.current = dedupKey;

      const target: LastLookupTarget = {
        query: normalized,
        kind: targetKind,
        platform: targetPlatform,
      };
      lastLookupRef.current = target;
      setLastLookup(target);
      onLookupStart();
      setLookupError(null);
      isLoadingRef.current = true;
      setIsLoading(true);
      setLoadingLabel(
        `正在实时查询 ${normalized}（${targetPlatform} · ${targetKind === 'ea_name' ? 'EA ID' : '数字 UID'}）…`,
      );

      try {
        const res = await api.lookupPlayer({
          request_id: reqId,
          query: normalized,
          kind: targetKind,
          platform: targetPlatform,
          mode: 'live',
          refresh,
        });
        if (activeRequestIdRef.current !== reqId) return;

        setSnapshot(res);
        setLookupError(null);
        isLoadingRef.current = false;
        setIsLoading(false);
        setLoadingLabel('');
        inFlightKeyRef.current = null;
        onLookupSuccess();
      } catch (e) {
        if (activeRequestIdRef.current !== reqId) return;
        const err = e as AppError;
        setLookupError(err);
        setSnapshot(err.cached_fallback ?? null);
        isLoadingRef.current = false;
        setIsLoading(false);
        setLoadingLabel('');
        inFlightKeyRef.current = null;
        onRefreshProviderHealth();
      }
    },
    [api, invalidateInFlight, onLookupStart, onLookupSuccess, onRefreshProviderHealth],
  );

  // Direct click on any Predator Leaderboard player -> exact profile + live match history + squad enrichment
  const executeLeaderboardLookup = useCallback(
    async (
      profileSlug: string,
      displayName: string,
      targetPlatform: Platform,
      refresh = false,
    ) => {
      const dedupKey = `lb:${targetPlatform}:${profileSlug}:${refresh}`;
      if (inFlightKeyRef.current === dedupKey) return;

      const seq = ++requestSeqRef.current;
      const reqId = `lb-${seq}`;
      activeRequestIdRef.current = reqId;
      inFlightKeyRef.current = dedupKey;

      const target: LastLookupTarget = {
        query: displayName,
        kind: 'ea_name',
        platform: targetPlatform,
      };
      lastLookupRef.current = target;
      setLastLookup(target);
      onLookupStart();
      setLookupError(null);
      isLoadingRef.current = true;
      setIsLoading(true);
      setLoadingLabel(`正在拉取猎杀玩家 ${displayName} 的实时战绩与排位对局…`);

      try {
        const res = await api.lookupLeaderboardPlayer({
          profile_slug: profileSlug,
          platform: targetPlatform,
          request_id: reqId,
          refresh,
        });
        if (activeRequestIdRef.current !== reqId) return;

        setSnapshot(res);
        setLookupError(null);
        isLoadingRef.current = false;
        setIsLoading(false);
        setLoadingLabel('');
        inFlightKeyRef.current = null;
        onLookupSuccess();
      } catch (e) {
        if (activeRequestIdRef.current !== reqId) return;
        const err = e as AppError;
        setLookupError(err);
        setSnapshot(err.cached_fallback ?? null);
        isLoadingRef.current = false;
        setIsLoading(false);
        setLoadingLabel('');
        inFlightKeyRef.current = null;
        onRefreshProviderHealth();
      }
    },
    [api, onLookupStart, onLookupSuccess, onRefreshProviderHealth],
  );

  const loadCachedSnapshot = useCallback(
    async (params: LoadCachedParams, opts: LoadCachedOptions): Promise<LoadCachedOutcome> => {
      invalidateInFlight();
      const seq = ++requestSeqRef.current;
      const reqId = `${opts.tag}-${seq}`;
      activeRequestIdRef.current = reqId;
      try {
        const loaded = await api.loadCached(params);
        if (activeRequestIdRef.current !== reqId) return 'stale';
        activeRequestIdRef.current = null;
        if (loaded) {
          setSnapshot(loaded);
          setLookupError(null);
          return 'loaded';
        }
        if (opts.notFoundMessage) onNotify(opts.notFoundMessage);
        return 'not_found';
      } catch (e) {
        if (activeRequestIdRef.current !== reqId) return 'stale';
        activeRequestIdRef.current = null;
        onNotify((e as AppError).message || opts.errorMessage);
        return 'error';
      }
    },
    [api, invalidateInFlight, onNotify],
  );

  const handleSubmitLookup = useCallback(
    (targetQuery: string, targetKind: LookupKind, targetPlatform: Platform) => {
      void executeLookup(targetQuery, targetKind, targetPlatform, false);
    },
    [executeLookup],
  );

  const handleSelectLeaderboardEntry = useCallback(
    (entry: LeaderboardEntry) => {
      searchBarRef.current?.sync({ query: entry.display_name, platform: entry.platform });
      void executeLeaderboardLookup(entry.profile_slug, entry.display_name, entry.platform, false);
    },
    [searchBarRef, executeLeaderboardLookup],
  );

  const handleSelectPlayerName = useCallback(
    (name: string, targetPlatform?: Platform, profileSlug?: string | null) => {
      const plat = targetPlatform ?? platformRef.current;
      const cleanName = name.trim();
      if (!cleanName) return;

      searchBarRef.current?.sync({ query: cleanName, platform: plat, clearInlineError: true });
      if (profileSlug && profileSlug.trim()) {
        void executeLeaderboardLookup(profileSlug.trim(), cleanName, plat, false);
        return;
      }

      void (async () => {
        const resolveSeq = ++requestSeqRef.current;
        const pendingReqId = `resolve-${resolveSeq}`;
        activeRequestIdRef.current = pendingReqId;
        inFlightKeyRef.current = null;

        const target: LastLookupTarget = { query: cleanName, kind: 'ea_name', platform: plat };
        lastLookupRef.current = target;
        setLastLookup(target);
        onLookupStart();
        setLookupError(null);
        isLoadingRef.current = true;
        setIsLoading(true);
        setLoadingLabel(`正在匹配玩家 ${cleanName}（${plat}）的档案…`);

        try {
          const hits = await api.searchPlayers(cleanName, plat);
          if (activeRequestIdRef.current !== pendingReqId) return;
          const lowerName = cleanName.toLowerCase();
          const exact = hits.find(
            (h) =>
              h.display_name.trim().toLowerCase() === lowerName &&
              Boolean(h.profile_slug && h.profile_slug.trim()),
          );
          if (exact?.profile_slug) {
            await executeLeaderboardLookup(
              exact.profile_slug.trim(),
              exact.display_name,
              exact.platform,
              false,
            );
            return;
          }
        } catch {
          if (activeRequestIdRef.current !== pendingReqId) return;
        }

        searchBarRef.current?.sync({ kind: 'ea_name' });
        await executeLookup(cleanName, 'ea_name', plat, false);
      })();
    },
    [api, platformRef, searchBarRef, onLookupStart, executeLeaderboardLookup, executeLookup],
  );

  const handleOpenRecent = useCallback(
    async (entry: RecentQueryEntry) => {
      onActivateSearchTab();
      if (entry.source === 'apex_ranked') {
        searchBarRef.current?.sync({
          query: entry.display_name,
          platform: entry.platform,
          clearInlineError: true,
        });
        void executeLeaderboardLookup(entry.profile_key, entry.display_name, entry.platform, false);
        return;
      }
      if (entry.namespace === 'manual_import') {
        searchBarRef.current?.sync({ platform: entry.platform, clearInlineError: true });
        const outcome = await loadCachedSnapshot(
          {
            namespace: 'manual_import',
            source: entry.source,
            platform: entry.platform,
            profile_key: entry.profile_key,
            season: null,
            split: null,
          },
          { tag: 'recent-manual', errorMessage: '读取本地手动导入快照失败。' },
        );
        if (outcome === 'loaded') {
          searchBarRef.current?.sync({ query: entry.display_name });
          onCachedLoaded();
          return;
        }
        if (outcome !== 'not_found') return;
      }
      searchBarRef.current?.sync({
        query: entry.query,
        kind: entry.kind,
        platform: entry.platform,
        clearInlineError: true,
      });
      void executeLookup(entry.query, entry.kind, entry.platform, false);
    },
    [
      onActivateSearchTab,
      searchBarRef,
      executeLeaderboardLookup,
      loadCachedSnapshot,
      onCachedLoaded,
      executeLookup,
    ],
  );

  const handleOpenCached = useCallback(
    async (summary: CachedSnapshotSummary) => {
      searchBarRef.current?.sync({ clearInlineError: true });
      const outcome = await loadCachedSnapshot(
        {
          namespace: summary.namespace,
          source: summary.source,
          platform: summary.platform,
          profile_key: summary.profile_key,
          season: summary.season,
          split: summary.split,
        },
        {
          tag: 'cached',
          errorMessage: '读取本地快照失败。',
          notFoundMessage: '未找到对应本地快照。',
        },
      );
      if (outcome === 'loaded') {
        searchBarRef.current?.sync({ query: summary.display_name, platform: summary.platform });
        onCachedLoaded();
      }
    },
    [searchBarRef, loadCachedSnapshot, onCachedLoaded],
  );

  const handleSelectLocalRecall = useCallback(
    (item: LocalRecallItem) => {
      if (item.entry) {
        void handleOpenRecent(item.entry);
        return;
      }
      if (item.cached) {
        void handleOpenCached(item.cached);
        return;
      }
      searchBarRef.current?.sync({
        query: item.query,
        kind: item.kind,
        platform: item.platform,
        clearInlineError: true,
      });
      void executeLookup(item.query, item.kind, item.platform, false);
    },
    [handleOpenRecent, handleOpenCached, searchBarRef, executeLookup],
  );

  const handleSelectSuggestion = useCallback(
    (s: SearchSuggestion) => {
      if (s.profile_slug && s.profile_slug.trim()) {
        const slug = s.profile_slug.trim();
        searchBarRef.current?.sync({
          query: s.display_name,
          platform: s.platform,
          clearInlineError: true,
        });
        void executeLeaderboardLookup(slug, s.display_name, s.platform, false);
        return;
      }
      if (s.player_uid && s.player_uid.trim()) {
        const uid = s.player_uid.trim();
        searchBarRef.current?.sync({
          query: uid,
          kind: 'als_profile_key',
          platform: s.platform,
          clearInlineError: true,
        });
        void executeLookup(uid, 'als_profile_key', s.platform, false);
        return;
      }
      searchBarRef.current?.sync({
        query: s.display_name,
        kind: 'ea_name',
        platform: s.platform,
        clearInlineError: true,
      });
      void executeLookup(s.display_name, 'ea_name', s.platform, false);
    },
    [searchBarRef, executeLeaderboardLookup, executeLookup],
  );

  const handleSelectCandidate = useCallback(
    async (cand: PlayerCandidate) => {
      searchBarRef.current?.sync({});
      if (cand.source === 'manual_import') {
        const outcome = await loadCachedSnapshot(
          {
            namespace: 'manual_import',
            source: cand.source,
            platform: cand.platform,
            profile_key: cand.profile_key,
            season: null,
            split: null,
          },
          { tag: 'cand-manual', errorMessage: '读取本地手动导入快照失败。' },
        );
        if (outcome !== 'not_found') return;
      }
      searchBarRef.current?.sync({
        query: cand.profile_key,
        kind: 'als_profile_key',
        platform: cand.platform,
      });
      void executeLookup(cand.profile_key, 'als_profile_key', cand.platform, false);
    },
    [searchBarRef, loadCachedSnapshot, executeLookup],
  );

  const handleLookupUid = useCallback(
    (uid: string, plat: Platform) => {
      searchBarRef.current?.sync({ query: uid, kind: 'als_profile_key', platform: plat });
      void executeLookup(uid, 'als_profile_key', plat, false);
    },
    [searchBarRef, executeLookup],
  );

  const handleRefreshProfile = useCallback(() => {
    const current = snapshotRef.current;
    if (!current) return;
    if (current.player.source === 'apex_ranked') {
      void executeLeaderboardLookup(
        current.apex_ranked_slug || current.player.profile_key,
        current.player.display_name,
        current.player.platform,
        true,
      );
    } else {
      void executeLookup(
        current.player.profile_key,
        PURE_DIGITS_RE.test(current.player.profile_key) ? 'als_profile_key' : 'ea_name',
        current.player.platform,
        true,
      );
    }
  }, [executeLeaderboardLookup, executeLookup]);

  const handleTryAlsNameLookup = useCallback(
    (name: string) => {
      const targetPlatform = snapshotRef.current?.player.platform ?? platformRef.current;
      searchBarRef.current?.sync({ query: name, kind: 'ea_name' });
      void executeLookup(name, 'ea_name', targetPlatform, false);
    },
    [platformRef, searchBarRef, executeLookup],
  );

  return {
    snapshot,
    snapshotRef,
    setSnapshot,
    lookupError,
    inputError,
    clearInputError,
    isLoading,
    isLoadingRef,
    loadingLabel,
    lastLookup,
    lastLookupRef,
    executeLookup,
    executeLeaderboardLookup,
    handleSubmitLookup,
    handleSelectLeaderboardEntry,
    handleSelectPlayerName,
    handleOpenRecent,
    handleOpenCached,
    handleSelectLocalRecall,
    handleSelectSuggestion,
    handleSelectCandidate,
    handleLookupUid,
    handleRefreshProfile,
    handleTryAlsNameLookup,
    cancelInFlight,
    resetView,
    applyImportedSnapshot,
  };
}
