import { FormEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { tauriApi, type ApexDeskApi } from './api/client';
import { formatLegendName, formatThousands, formatTierZh } from './api/legends';
import type {
  ApiKeyStatus,
  AppError,
  AppSettings,
  CachedSnapshotSummary,
  ClearScope,
  DataNamespace,
  LeaderboardEntry,
  LeaderboardPage,
  LiveLobbiesSnapshot,
  LookupKind,
  MapRotationSnapshot,
  OpenSourceTarget,
  Platform,
  PlayerCandidate,
  PredatorCapSnapshot,
  ProviderHealth,
  RankedCard,
  RecentQueryEntry,
  SearchSuggestion,
  ShareWindowMode,
  Snapshot,
  SourceId,
  StorageStatus,
} from './api/types';
import {
  BrandMark,
  HistoryIcon,
  MapIcon,
  SearchIcon,
  SettingsIcon,
  SquadIcon,
  TrophyIcon,
} from './components/Icons';
import { MatchDrawer } from './components/MatchDrawer';
import { ProviderHealthModal } from './components/ProviderHealthModal';
import { DashboardView } from './features/dashboard/DashboardView';
import { HistoryView } from './features/history/HistoryView';
import { ImportModal } from './features/import/ImportModal';
import { LeaderboardView } from './features/leaderboard/LeaderboardView';
import { LobbiesView } from './features/lobbies/LobbiesView';
import { ProfileView } from './features/profile/ProfileView';
import { RotationView } from './features/rotation/RotationView';
import { SettingsView } from './features/settings/SettingsView';
import { ShareModal } from './features/share/ShareModal';

type NavTab = 'search' | 'leaderboard' | 'lobbies' | 'rotation' | 'history' | 'settings';

interface LocalRecallItem {
  id: string;
  display_name: string;
  query: string;
  profile_key: string;
  platform: Platform;
  kind: LookupKind;
  rank: string | null;
  current_rp: number | null;
  source: SourceId;
  namespace: DataNamespace;
  avatar_url?: string | null;
  entry?: RecentQueryEntry;
  cached?: CachedSnapshotSummary;
}

type UnifiedDropdownItem =
  | { kind: 'local'; key: string; item: LocalRecallItem }
  | { kind: 'online'; key: string; item: SearchSuggestion };

export interface AppProps {
  api?: ApexDeskApi;
  nowProvider?: () => number;
}

function renderHighlightedMatch(text: string, term: string): ReactNode {
  const needle = term.trim().toLowerCase();
  if (!needle) return text;
  const idx = text.toLowerCase().indexOf(needle);
  if (idx < 0) return text;
  const end = idx + needle.length;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="search-hl">{text.slice(idx, end)}</mark>
      {text.slice(end)}
    </>
  );
}

function scoreLocalRecallMatch(item: LocalRecallItem, needle: string): number {
  const fields = [item.display_name, item.query, item.profile_key]
    .filter(Boolean)
    .map((f) => f.trim().toLowerCase());
  let best = -1;
  for (const field of fields) {
    if (!field) continue;
    if (field === needle) return 0;
    if (field.startsWith(needle)) {
      best = best === -1 ? 1 : Math.min(best, 1);
    } else if (field.includes(needle)) {
      best = best === -1 ? 2 : Math.min(best, 2);
    }
  }
  return best;
}

function validateClientInput(query: string, kind: LookupKind): string | null {
  const trimmed = query.trim();
  if (!trimmed) return '请输入玩家 EA ID 或数字 UID 后再查询。';
  if (trimmed.length > 64) return '输入长度不能超过 64 个字符。';
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return '输入不能包含控制字符。';
  if (/[\\/?#]|:\/\//.test(trimmed)) {
    return '仅接受玩家昵称或数字 UID，不接受链接或路径分隔符。';
  }
  if ((kind === 'als_profile_key' || kind === 'verified_uid') && !/^\d{1,32}$/.test(trimmed)) {
    return '数字 UID 仅支持 0–9；若查询昵称请切换为 EA ID。';
  }
  return null;
}

export function App({ api = tauriApi, nowProvider }: AppProps) {
  const [activeTab, setActiveTab] = useState<NavTab>('search');
  const [platform, setPlatform] = useState<Platform>('PC');
  const [kind, setKind] = useState<LookupKind>('ea_name');
  const [query, setQuery] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);

  // Top search bar instant local recall + online suggestions
  const [onlineSuggestions, setOnlineSuggestions] = useState<SearchSuggestion[]>([]);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(-1);

  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [lookupError, setLookupError] = useState<AppError | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState<string>('');
  const [windowMode, setWindowMode] = useState<ShareWindowMode>('recent5');

  // Live esports cockpit dashboard state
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

  const requestSeqRef = useRef(0);
  const activeRequestIdRef = useRef<string | null>(null);
  const inFlightKeyRef = useRef<string | null>(null);
  const dashSeqRef = useRef(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);
  const searchSeqRef = useRef(0);
  const suppressSuggestRef = useRef(false);

  const notify = useCallback((msg: string) => setToast(msg), []);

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

  // Initial load: local state + live dashboard telemetry (Predator cap, maps, Top 10, live lobbies)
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

  // Deduplicated local recall pool from both recentQueries and cachedSnapshots (most-recent first)
  const localRecallPool = useMemo<LocalRecallItem[]>(() => {
    const pool: LocalRecallItem[] = [];
    const seenProfileKeys = new Set<string>();
    const seenDisplayNames = new Set<string>();

    for (const r of recentQueries) {
      const pkKey = `${r.platform}:${r.profile_key.trim().toLowerCase()}`;
      const dnKey = r.display_name.trim()
        ? `${r.platform}:${r.display_name.trim().toLowerCase()}`
        : '';
      if (seenProfileKeys.has(pkKey) || (dnKey && seenDisplayNames.has(dnKey))) {
        continue;
      }
      seenProfileKeys.add(pkKey);
      if (dnKey) seenDisplayNames.add(dnKey);
      pool.push({
        id: r.id,
        display_name: r.display_name,
        query: r.query,
        profile_key: r.profile_key,
        platform: r.platform,
        kind: r.kind,
        rank: r.rank,
        current_rp: r.current_rp,
        source: r.source,
        namespace: r.namespace,
        avatar_url: r.avatar_url ?? null,
        entry: r,
      });
    }

    for (const c of cachedSnapshots) {
      const pkKey = `${c.platform}:${c.profile_key.trim().toLowerCase()}`;
      const dnKey = c.display_name.trim()
        ? `${c.platform}:${c.display_name.trim().toLowerCase()}`
        : '';
      if (seenProfileKeys.has(pkKey) || (dnKey && seenDisplayNames.has(dnKey))) {
        continue;
      }
      seenProfileKeys.add(pkKey);
      if (dnKey) seenDisplayNames.add(dnKey);
      const isUid = /^\d+$/.test(c.profile_key.trim());
      pool.push({
        id: c.composite_key,
        display_name: c.display_name,
        query: isUid ? c.profile_key : c.display_name,
        profile_key: c.profile_key,
        platform: c.platform,
        kind: isUid ? 'als_profile_key' : 'ea_name',
        rank: c.rank,
        current_rp: c.current_rp,
        source: c.source,
        namespace: c.namespace,
        avatar_url: null,
        cached: c,
      });
    }

    return pool;
  }, [recentQueries, cachedSnapshots]);

  const trimmedQuery = query.trim();

  // Instant (0ms) local substring recall: prefix matches first, then substring matches, preserving recency
  const matchedLocalItems = useMemo<LocalRecallItem[]>(() => {
    if (localRecallPool.length === 0) return [];
    if (!trimmedQuery) {
      return localRecallPool.slice(0, 8);
    }
    const needle = trimmedQuery.toLowerCase();
    const scored: { item: LocalRecallItem; score: number; idx: number }[] = [];
    for (let i = 0; i < localRecallPool.length; i++) {
      const item = localRecallPool[i]!;
      const score = scoreLocalRecallMatch(item, needle);
      if (score >= 0) {
        scored.push({ item, score, idx: i });
      }
    }
    scored.sort((a, b) => (a.score !== b.score ? a.score - b.score : a.idx - b.idx));
    return scored.slice(0, 8).map((x) => x.item);
  }, [localRecallPool, trimmedQuery]);

  // Deduplicate online matches against already-displayed local matches
  const filteredOnlineSuggestions = useMemo<SearchSuggestion[]>(() => {
    if (kind !== 'ea_name' || trimmedQuery.length < 2 || onlineSuggestions.length === 0) {
      return [];
    }
    const localKeys = new Set(
      matchedLocalItems.map((m) => `${m.platform}:${m.display_name.trim().toLowerCase()}`),
    );
    return onlineSuggestions.filter(
      (s) => !localKeys.has(`${s.platform}:${s.display_name.trim().toLowerCase()}`),
    );
  }, [kind, trimmedQuery, onlineSuggestions, matchedLocalItems]);

  const dropdownItems = useMemo<UnifiedDropdownItem[]>(() => {
    const list: UnifiedDropdownItem[] = [];
    for (const item of matchedLocalItems) {
      list.push({ kind: 'local', key: `local:${item.id}`, item });
    }
    for (const s of filteredOnlineSuggestions) {
      list.push({
        kind: 'online',
        key: `online:${s.platform}:${s.profile_slug ?? s.player_uid ?? s.display_name}`,
        item: s,
      });
    }
    return list;
  }, [matchedLocalItems, filteredOnlineSuggestions]);

  const showDropdown = suggestionsOpen && dropdownItems.length > 0;

  useEffect(() => {
    if (activeSuggestionIdx >= dropdownItems.length) {
      setActiveSuggestionIdx(-1);
    }
  }, [activeSuggestionIdx, dropdownItems.length]);

  useEffect(() => {
    if (!showDropdown || activeSuggestionIdx < 0) return;
    const activeId = `search-opt-${activeSuggestionIdx}`;
    document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' });
  }, [showDropdown, activeSuggestionIdx]);

  // Immediately clear stale online suggestions when platform changes
  useEffect(() => {
    searchSeqRef.current += 1;
    setOnlineSuggestions([]);
    setActiveSuggestionIdx(-1);
  }, [platform]);

  // Debounced instant online player search suggestions (260ms) in EA ID mode
  useEffect(() => {
    const trimmed = query.trim();
    if (
      suppressSuggestRef.current ||
      kind !== 'ea_name' ||
      trimmed.length < 2 ||
      validateClientInput(trimmed, kind) !== null ||
      /^\d{8,}$/.test(trimmed)
    ) {
      searchSeqRef.current += 1;
      setOnlineSuggestions([]);
      return;
    }

    const isFocused = document.activeElement === searchInputRef.current;
    if (!suggestionsOpen || !isFocused) {
      searchSeqRef.current += 1;
      return;
    }

    const seq = ++searchSeqRef.current;
    const timer = window.setTimeout(() => {
      if (
        searchSeqRef.current !== seq ||
        suppressSuggestRef.current ||
        document.activeElement !== searchInputRef.current
      ) {
        return;
      }
      api
        .searchPlayers(trimmed, platform)
        .then((res) => {
          if (
            searchSeqRef.current !== seq ||
            suppressSuggestRef.current ||
            document.activeElement !== searchInputRef.current
          ) {
            return;
          }
          setOnlineSuggestions(res);
          if (res.length > 0) {
            setSuggestionsOpen(true);
          }
        })
        .catch(() => {
          if (searchSeqRef.current !== seq) return;
          setOnlineSuggestions([]);
        });
    }, 260);

    return () => {
      window.clearTimeout(timer);
    };
  }, [api, kind, platform, query, suggestionsOpen]);

  // Click outside closes search suggestion dropdown
  useEffect(() => {
    if (!suggestionsOpen) return;
    const onPointerDown = (e: Event) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        searchSeqRef.current += 1;
        setSuggestionsOpen(false);
        setActiveSuggestionIdx(-1);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [suggestionsOpen]);

  const invalidateInFlightLookup = useCallback(() => {
    activeRequestIdRef.current = null;
    inFlightKeyRef.current = null;
    setIsLoading(false);
    setLoadingLabel('');
  }, []);

  const cancelInFlight = useCallback(() => {
    if (!isLoading) return;
    invalidateInFlightLookup();
    notify('已取消本次在线查询。');
  }, [isLoading, invalidateInFlightLookup, notify]);

  // Global keyboard shortcuts: Esc closes dropdown or cancels loading; '/' focuses query input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showDropdown) {
          searchSeqRef.current += 1;
          setSuggestionsOpen(false);
          setActiveSuggestionIdx(-1);
          return;
        }
        if (isLoading && !selectedCard && !importOpen && !shareOpen && !healthOpen) {
          cancelInFlight();
          return;
        }
      }
      if (
        e.key === '/' &&
        !selectedCard &&
        !importOpen &&
        !shareOpen &&
        !healthOpen &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement) &&
        !(e.target instanceof HTMLSelectElement)
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showDropdown, isLoading, selectedCard, importOpen, shareOpen, healthOpen, cancelInFlight]);

  const executeLookup = useCallback(
    async (
      targetQuery: string,
      targetKind: LookupKind,
      targetPlatform: Platform,
      refresh = false,
    ) => {
      const validationErr = validateClientInput(targetQuery, targetKind);
      if (validationErr) {
        invalidateInFlightLookup();
        setInputError(validationErr);
        return;
      }
      setInputError(null);

      const normalized = targetQuery.trim();
      const dedupKey = `live:${targetPlatform}:${targetKind}:${normalized.toLowerCase()}:${refresh}`;
      if (inFlightKeyRef.current === dedupKey) {
        return;
      }

      const seq = ++requestSeqRef.current;
      const reqId = `req-${seq}`;
      activeRequestIdRef.current = reqId;
      inFlightKeyRef.current = dedupKey;

      setActiveTab('search');
      setLookupError(null);
      setSelectedCard(null);
      setShareOpen(false);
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

        if (activeRequestIdRef.current !== reqId) {
          return;
        }

        setSnapshot(res);
        setLookupError(null);
        setWindowMode('recent5');
        setIsLoading(false);
        setLoadingLabel('');
        inFlightKeyRef.current = null;
        void refreshLocalLists();
        api.getProviderHealth().then(setProviderHealth).catch(() => {});
      } catch (e) {
        if (activeRequestIdRef.current !== reqId) {
          return;
        }
        const err = e as AppError;
        setLookupError(err);
        if (err.cached_fallback) {
          setSnapshot(err.cached_fallback);
        } else {
          setSnapshot(null);
        }
        setIsLoading(false);
        setLoadingLabel('');
        inFlightKeyRef.current = null;
        api.getProviderHealth().then(setProviderHealth).catch(() => {});
      }
    },
    [api, invalidateInFlightLookup, refreshLocalLists],
  );

  // Direct click on ANY Predator Leaderboard player -> exact profile + live match history + ALS/Live Squad enrichment!
  const executeLeaderboardLookup = useCallback(
    async (profileSlug: string, displayName: string, targetPlatform: Platform, refresh = false) => {
      const seq = ++requestSeqRef.current;
      const reqId = `lb-${seq}`;
      activeRequestIdRef.current = reqId;
      inFlightKeyRef.current = `lb:${targetPlatform}:${profileSlug}`;

      setActiveTab('search');
      setLookupError(null);
      setSelectedCard(null);
      setShareOpen(false);
      setIsLoading(true);
      setLoadingLabel(`正在拉取猎杀玩家 ${displayName} 的实时战绩与排位对局…`);

      try {
        const res = await api.lookupLeaderboardPlayer({
          profile_slug: profileSlug,
          platform: targetPlatform,
          request_id: reqId,
          refresh,
        });
        if (activeRequestIdRef.current !== reqId) {
          return;
        }
        setSnapshot(res);
        setLookupError(null);
        setWindowMode('recent5');
        setIsLoading(false);
        setLoadingLabel('');
        inFlightKeyRef.current = null;
        void refreshLocalLists();
      } catch (e) {
        if (activeRequestIdRef.current !== reqId) {
          return;
        }
        setLookupError(e as AppError);
        setSnapshot(null);
        setIsLoading(false);
        setLoadingLabel('');
        inFlightKeyRef.current = null;
      }
    },
    [api, refreshLocalLists],
  );

  // Click ANY teammate or live-lobby player -> profile_slug direct, else searchPlayers exact match, else EA ID fallback
  const handleSelectPlayerName = useCallback(
    async (name: string, targetPlatform?: Platform, profileSlug?: string | null) => {
      const plat = targetPlatform ?? platform;
      const cleanName = name.trim();
      if (!cleanName) return;

      suppressSuggestRef.current = true;
      searchSeqRef.current += 1;
      setSuggestionsOpen(false);
      setActiveSuggestionIdx(-1);
      setOnlineSuggestions([]);
      setInputError(null);
      setPlatform(plat);
      setQuery(cleanName);

      if (profileSlug && profileSlug.trim()) {
        await executeLeaderboardLookup(profileSlug.trim(), cleanName, plat, false);
        return;
      }

      const resolveSeq = ++requestSeqRef.current;
      const pendingReqId = `resolve-${resolveSeq}`;
      activeRequestIdRef.current = pendingReqId;
      inFlightKeyRef.current = null;

      setActiveTab('search');
      setLookupError(null);
      setSelectedCard(null);
      setShareOpen(false);
      setIsLoading(true);
      setLoadingLabel(`正在匹配玩家 ${cleanName}（${plat}）的档案…`);

      try {
        const hits = await api.searchPlayers(cleanName, plat);
        if (activeRequestIdRef.current !== pendingReqId) {
          return;
        }
        const exact = hits.find(
          (h) =>
            h.display_name.trim().toLowerCase() === cleanName.toLowerCase() &&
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
        if (activeRequestIdRef.current !== pendingReqId) {
          return;
        }
      }

      setKind('ea_name');
      await executeLookup(cleanName, 'ea_name', plat, false);
    },
    [api, platform, executeLeaderboardLookup, executeLookup],
  );

  const onSelectPlayerName = useCallback(
    (name: string, plat?: Platform, profileSlug?: string | null) => {
      void handleSelectPlayerName(name, plat, profileSlug);
    },
    [handleSelectPlayerName],
  );

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    suppressSuggestRef.current = true;
    searchSeqRef.current += 1;
    setSuggestionsOpen(false);
    setActiveSuggestionIdx(-1);
    void executeLookup(query, kind, platform, false);
  }

  function handleSelectLocalRecall(item: LocalRecallItem) {
    suppressSuggestRef.current = true;
    searchSeqRef.current += 1;
    setSuggestionsOpen(false);
    setActiveSuggestionIdx(-1);
    setOnlineSuggestions([]);
    setInputError(null);

    if (item.entry) {
      void handleOpenRecent(item.entry);
      return;
    }
    if (item.cached) {
      void handleOpenCached(item.cached);
      return;
    }
    setPlatform(item.platform);
    setKind(item.kind);
    setQuery(item.query);
    void executeLookup(item.query, item.kind, item.platform, false);
  }

  function handleSelectSuggestion(s: SearchSuggestion) {
    suppressSuggestRef.current = true;
    searchSeqRef.current += 1;
    setSuggestionsOpen(false);
    setActiveSuggestionIdx(-1);
    setOnlineSuggestions([]);
    setInputError(null);
    setPlatform(s.platform);

    if (s.profile_slug && s.profile_slug.trim()) {
      setQuery(s.display_name);
      void executeLeaderboardLookup(s.profile_slug.trim(), s.display_name, s.platform, false);
      return;
    }
    if (s.player_uid && s.player_uid.trim()) {
      setKind('als_profile_key');
      setQuery(s.player_uid.trim());
      void executeLookup(s.player_uid.trim(), 'als_profile_key', s.platform, false);
      return;
    }
    setKind('ea_name');
    setQuery(s.display_name);
    void executeLookup(s.display_name, 'ea_name', s.platform, false);
  }

  function handleSelectLeaderboardEntry(entry: LeaderboardEntry) {
    suppressSuggestRef.current = true;
    searchSeqRef.current += 1;
    setSuggestionsOpen(false);
    setActiveSuggestionIdx(-1);
    setQuery(entry.display_name);
    setPlatform(entry.platform);
    void executeLeaderboardLookup(entry.profile_slug, entry.display_name, entry.platform, false);
  }

  async function handleOpenExternal(target: OpenSourceTarget, identifier: string | null = null) {
    try {
      await api.openSource({ target, platform, identifier });
    } catch (e) {
      notify((e as AppError).message || '无法打开外部链接。');
    }
  }

  async function handleCopyText(text: string, label: string) {
    try {
      await api.copyToClipboard(text);
      notify(`已复制${label}。`);
    } catch (e) {
      notify((e as AppError).message || '复制失败。');
    }
  }

  async function handleSelectCandidate(cand: PlayerCandidate) {
    suppressSuggestRef.current = true;
    searchSeqRef.current += 1;
    setSuggestionsOpen(false);
    setActiveSuggestionIdx(-1);
    if (cand.source === 'manual_import') {
      invalidateInFlightLookup();
      const seq = ++requestSeqRef.current;
      const reqId = `cand-manual-${seq}`;
      activeRequestIdRef.current = reqId;
      try {
        const loaded = await api.loadCached({
          namespace: 'manual_import',
          source: cand.source,
          platform: cand.platform,
          profile_key: cand.profile_key,
          season: null,
          split: null,
        });
        if (activeRequestIdRef.current !== reqId) return;
        activeRequestIdRef.current = null;
        if (loaded) {
          setSnapshot(loaded);
          setLookupError(null);
          return;
        }
      } catch (e) {
        if (activeRequestIdRef.current !== reqId) return;
        activeRequestIdRef.current = null;
        notify((e as AppError).message || '读取本地手动导入快照失败。');
        return;
      }
    }
    setPlatform(cand.platform);
    setKind('als_profile_key');
    setQuery(cand.profile_key);
    void executeLookup(cand.profile_key, 'als_profile_key', cand.platform, false);
  }

  async function handleOpenRecent(entry: RecentQueryEntry) {
    suppressSuggestRef.current = true;
    searchSeqRef.current += 1;
    setSuggestionsOpen(false);
    setActiveSuggestionIdx(-1);
    setActiveTab('search');
    setPlatform(entry.platform);
    if (entry.source === 'apex_ranked') {
      setQuery(entry.display_name);
      void executeLeaderboardLookup(entry.profile_key, entry.display_name, entry.platform, false);
      return;
    }
    if (entry.namespace === 'manual_import') {
      invalidateInFlightLookup();
      const seq = ++requestSeqRef.current;
      const reqId = `recent-manual-${seq}`;
      activeRequestIdRef.current = reqId;
      try {
        const loaded = await api.loadCached({
          namespace: 'manual_import',
          source: entry.source,
          platform: entry.platform,
          profile_key: entry.profile_key,
          season: null,
          split: null,
        });
        if (activeRequestIdRef.current !== reqId) return;
        activeRequestIdRef.current = null;
        if (loaded) {
          setQuery(entry.display_name);
          setSnapshot(loaded);
          setLookupError(null);
          setWindowMode('recent5');
          return;
        }
      } catch (e) {
        if (activeRequestIdRef.current !== reqId) return;
        activeRequestIdRef.current = null;
        notify((e as AppError).message || '读取本地手动导入快照失败。');
        return;
      }
    }
    setKind(entry.kind);
    setQuery(entry.query);
    void executeLookup(entry.query, entry.kind, entry.platform, false);
  }

  async function handleOpenCached(summary: CachedSnapshotSummary) {
    suppressSuggestRef.current = true;
    searchSeqRef.current += 1;
    setSuggestionsOpen(false);
    setActiveSuggestionIdx(-1);
    invalidateInFlightLookup();
    const seq = ++requestSeqRef.current;
    const reqId = `cached-${seq}`;
    activeRequestIdRef.current = reqId;
    try {
      const loaded = await api.loadCached({
        namespace: summary.namespace,
        source: summary.source,
        platform: summary.platform,
        profile_key: summary.profile_key,
        season: summary.season,
        split: summary.split,
      });
      if (activeRequestIdRef.current !== reqId) return;
      activeRequestIdRef.current = null;
      if (loaded) {
        setPlatform(summary.platform);
        setQuery(summary.display_name);
        setActiveTab('search');
        setSnapshot(loaded);
        setLookupError(null);
        setWindowMode('recent5');
      } else {
        notify('未找到对应本地快照。');
      }
    } catch (e) {
      if (activeRequestIdRef.current !== reqId) return;
      activeRequestIdRef.current = null;
      notify((e as AppError).message || '读取本地快照失败。');
    }
  }

  async function handleRemoveRecent(id: string) {
    try {
      const updated = await api.removeRecent(id);
      setRecentQueries(updated);
    } catch (e) {
      notify((e as AppError).message || '删除最近记录失败。');
    }
  }

  async function handleUpdateSettings(next: AppSettings) {
    try {
      const saved = await api.updateSettings(next);
      setSettings(saved);
      notify('设置已保存。');
    } catch (e) {
      notify((e as AppError).message || '保存设置失败。');
    }
  }

  async function handleSaveApiKey(rawKey: string): Promise<boolean> {
    try {
      const status = await api.saveApiKey(rawKey);
      setApiKeyStatus(status);
      api.getProviderHealth().then(setProviderHealth).catch(() => {});
      notify(`本机 API Key 已保存（${status.masked_hint ?? '已生效'}），正在刷新在线总览。`);
      void refreshDashboard(true);
      return true;
    } catch (e) {
      notify((e as AppError).message || '保存 API Key 失败。');
      return false;
    }
  }

  async function handleClearApiKey() {
    try {
      const status = await api.clearApiKey();
      setApiKeyStatus(status);
      api.getProviderHealth().then(setProviderHealth).catch(() => {});
      notify('已移除本机保存的 API Key。');
    } catch (e) {
      notify((e as AppError).message || '移除 API Key 失败。');
    }
  }

  async function handleClearData(scope: ClearScope) {
    try {
      const res = await api.clearLocalData(scope);
      await refreshLocalLists();
      if (scope === 'all' || (scope === 'manual_imports' && snapshot?.namespace === 'manual_import')) {
        setSnapshot(null);
      }
      notify(`已清除 ${res.deleted_recent} 条最近查询与 ${res.deleted_snapshots} 份本地缓存。`);
    } catch (e) {
      notify((e as AppError).message || '清除数据失败。');
    }
  }

  const isPureDigitsInNameMode = kind === 'ea_name' && /^\d{8,}$/.test(trimmedQuery);
  const overallHealthDot = apiKeyStatus?.configured ? 'dot-ok' : 'dot-partial';
  const localSectionTitle = trimmedQuery ? '本地查过的账号（智能匹配）' : '最近查过的账号';

  return (
    <div className="app-shell">
      {/* Esports Left Navigation Rail */}
      <aside className="sidebar" aria-label="主导航">
        <div className="brand">
          <BrandMark />
          <div className="brand-text">
            <div className="brand-title">ApexDesk</div>
            <div className="brand-sub">实时排位与猎杀榜</div>
          </div>
        </div>

        <nav className="nav-list">
          <button
            type="button"
            className={`nav-item ${activeTab === 'search' ? 'active' : ''}`}
            onClick={() => setActiveTab('search')}
            title="战绩总览"
            aria-current={activeTab === 'search' ? 'page' : undefined}
          >
            <SearchIcon />
            <span className="nav-label">战绩总览</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === 'leaderboard' ? 'active' : ''}`}
            onClick={() => setActiveTab('leaderboard')}
            title="猎杀排行榜"
            aria-current={activeTab === 'leaderboard' ? 'page' : undefined}
          >
            <TrophyIcon />
            <span className="nav-label">猎杀排行榜</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === 'lobbies' ? 'active' : ''}`}
            onClick={() => setActiveTab('lobbies')}
            title="实时车队"
            aria-current={activeTab === 'lobbies' ? 'page' : undefined}
          >
            <SquadIcon />
            <span className="nav-label">实时车队</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === 'rotation' ? 'active' : ''}`}
            onClick={() => setActiveTab('rotation')}
            title="地图与状态"
            aria-current={activeTab === 'rotation' ? 'page' : undefined}
          >
            <MapIcon />
            <span className="nav-label">地图与状态</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === 'history' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('history');
              void refreshLocalLists();
            }}
            title="本地记录"
            aria-current={activeTab === 'history' ? 'page' : undefined}
          >
            <HistoryIcon />
            <span className="nav-label">本地记录</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => setActiveTab('settings')}
            title="设置"
            aria-current={activeTab === 'settings' ? 'page' : undefined}
          >
            <SettingsIcon />
            <span className="nav-label">设置</span>
          </button>
        </nav>

        <div className="sidebar-footer">
          <span>在线实时直查 · ALS API</span>
          <span>按 / 快速定位搜索框</span>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="workspace">
        {/* Top Command Search Bar */}
        <header className="topbar">
          <form className="search-form" onSubmit={handleSearchSubmit} noValidate>
            <div className="search-bar-unified">
              <label htmlFor="platform-select" className="sr-only">
                平台
              </label>
              <select
                id="platform-select"
                className="select-input"
                value={platform}
                onChange={(e) => {
                  searchSeqRef.current += 1;
                  setOnlineSuggestions([]);
                  setActiveSuggestionIdx(-1);
                  setPlatform(e.target.value as Platform);
                }}
              >
                <option value="PC">PC</option>
                <option value="PS4">PS4</option>
                <option value="X1">Xbox</option>
                <option value="SWITCH">Switch</option>
              </select>

              <span className="search-divider" aria-hidden="true" />

              <label htmlFor="lookup-kind" className="sr-only">
                输入类型
              </label>
              <select
                id="lookup-kind"
                className="select-input"
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as LookupKind);
                  setInputError(null);
                  setSuggestionsOpen(false);
                  setActiveSuggestionIdx(-1);
                }}
              >
                <option value="ea_name">EA ID</option>
                <option value="als_profile_key">数字 UID</option>
              </select>

              <span className="search-divider" aria-hidden="true" />

              <label htmlFor="player-query-input" className="sr-only">
                玩家昵称或数字编号
              </label>
              <div className="search-wrap" ref={searchWrapRef}>
                <input
                  ref={searchInputRef}
                  id="player-query-input"
                  className="text-input"
                  type="text"
                  value={query}
                  onFocus={() => {
                    suppressSuggestRef.current = false;
                    setSuggestionsOpen(true);
                  }}
                  onClick={() => {
                    suppressSuggestRef.current = false;
                    setSuggestionsOpen(true);
                  }}
                  onBlur={(e) => {
                    if (!searchWrapRef.current?.contains(e.relatedTarget as Node | null)) {
                      searchSeqRef.current += 1;
                      setSuggestionsOpen(false);
                      setActiveSuggestionIdx(-1);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && showDropdown) {
                      e.preventDefault();
                      e.stopPropagation();
                      searchSeqRef.current += 1;
                      setSuggestionsOpen(false);
                      setActiveSuggestionIdx(-1);
                      return;
                    }
                    if (e.key === 'ArrowDown') {
                      if (!suggestionsOpen && dropdownItems.length > 0) {
                        e.preventDefault();
                        setSuggestionsOpen(true);
                        setActiveSuggestionIdx(0);
                        return;
                      }
                      if (showDropdown && dropdownItems.length > 0) {
                        e.preventDefault();
                        setActiveSuggestionIdx((prev) =>
                          prev < dropdownItems.length - 1 ? prev + 1 : 0,
                        );
                        return;
                      }
                    }
                    if (e.key === 'ArrowUp') {
                      if (showDropdown && dropdownItems.length > 0) {
                        e.preventDefault();
                        setActiveSuggestionIdx((prev) =>
                          prev > 0 ? prev - 1 : dropdownItems.length - 1,
                        );
                        return;
                      }
                    }
                    if (e.key === 'Enter' && showDropdown && activeSuggestionIdx >= 0) {
                      const chosen = dropdownItems[activeSuggestionIdx];
                      if (chosen) {
                        e.preventDefault();
                        if (chosen.kind === 'local') {
                          handleSelectLocalRecall(chosen.item);
                        } else {
                          handleSelectSuggestion(chosen.item);
                        }
                      }
                    }
                  }}
                  onChange={(e) => {
                    suppressSuggestRef.current = false;
                    setQuery(e.target.value);
                    setSuggestionsOpen(true);
                    setActiveSuggestionIdx(-1);
                    if (inputError) setInputError(null);
                  }}
                  placeholder={
                    kind === 'ea_name'
                      ? '点击带出查过的账号，或输入 EA ID / 片段实时匹配…'
                      : '点击带出查过的 UID，或输入数字 UID 实时查询…'
                  }
                  role="combobox"
                  autoComplete="off"
                  aria-autocomplete="list"
                  aria-expanded={showDropdown}
                  aria-controls={showDropdown ? 'search-suggestions-listbox' : undefined}
                  aria-activedescendant={
                    showDropdown && activeSuggestionIdx >= 0
                      ? `search-opt-${activeSuggestionIdx}`
                      : undefined
                  }
                />

                {query.length > 0 && (
                  <button
                    type="button"
                    className="search-clear-btn"
                    aria-label="清空输入"
                    title="清空输入"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      suppressSuggestRef.current = false;
                      searchSeqRef.current += 1;
                      setQuery('');
                      setOnlineSuggestions([]);
                      setInputError(null);
                      setActiveSuggestionIdx(-1);
                      setSuggestionsOpen(true);
                      searchInputRef.current?.focus();
                    }}
                  >
                    ×
                  </button>
                )}

                {showDropdown && (
                  <div
                    id="search-suggestions-listbox"
                    className="search-dropdown"
                    role="listbox"
                    aria-label="玩家搜索建议"
                  >
                    {matchedLocalItems.length > 0 && (
                      <>
                        <div className="search-section-head" role="presentation">
                          {localSectionTitle}
                        </div>
                        {matchedLocalItems.map((item, idx) => {
                          const isActive = activeSuggestionIdx === idx;
                          const showSubQuery =
                            item.query &&
                            item.query.trim().toLowerCase() !==
                              item.display_name.trim().toLowerCase();
                          const showProfileKey =
                            item.profile_key &&
                            item.profile_key.trim().toLowerCase() !==
                              item.display_name.trim().toLowerCase() &&
                            item.profile_key.trim().toLowerCase() !==
                              item.query.trim().toLowerCase();

                          return (
                            <button
                              key={`local:${item.id}`}
                              id={`search-opt-${idx}`}
                              type="button"
                              role="option"
                              aria-selected={isActive}
                              aria-label={`${item.display_name} ${item.platform}${item.rank ? ` ${item.rank}` : ''}${item.current_rp != null ? ` ${formatThousands(item.current_rp)} RP` : ''}`}
                              className={`search-suggestion-item ${isActive ? 'active' : ''}`}
                              onMouseDown={(e) => e.preventDefault()}
                              onMouseEnter={() => setActiveSuggestionIdx(idx)}
                              onClick={() => handleSelectLocalRecall(item)}
                            >
                              <div
                                style={{
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: 2,
                                  minWidth: 0,
                                }}
                              >
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 6,
                                    minWidth: 0,
                                  }}
                                >
                                  <span
                                    style={{
                                      fontWeight: 700,
                                      fontSize: 13.5,
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    {renderHighlightedMatch(item.display_name, trimmedQuery)}
                                  </span>
                                  <span
                                    className="badge"
                                    style={{ fontSize: 10.5, padding: '0 6px', flexShrink: 0 }}
                                  >
                                    {item.platform}
                                  </span>
                                  {item.namespace === 'manual_import' && (
                                    <span
                                      className="badge badge-warn"
                                      style={{ fontSize: 10.5, padding: '0 6px', flexShrink: 0 }}
                                    >
                                      手动导入
                                    </span>
                                  )}
                                </div>
                                <span
                                  style={{
                                    fontSize: 11.5,
                                    color: 'var(--text-secondary)',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {item.rank ??
                                    (item.kind === 'als_profile_key' || item.kind === 'verified_uid'
                                      ? '数字 UID'
                                      : 'EA ID')}
                                  {showSubQuery && (
                                    <>
                                      {' · '}
                                      <span className="mono">
                                        {renderHighlightedMatch(item.query, trimmedQuery)}
                                      </span>
                                    </>
                                  )}
                                  {showProfileKey && (
                                    <>
                                      {' · '}
                                      <span className="mono">
                                        {renderHighlightedMatch(item.profile_key, trimmedQuery)}
                                      </span>
                                    </>
                                  )}
                                </span>
                              </div>
                              <span
                                className="tabular"
                                style={{
                                  fontWeight: 700,
                                  fontSize: 13,
                                  color:
                                    item.current_rp != null
                                      ? 'var(--pred-gold)'
                                      : 'var(--text-muted)',
                                  flexShrink: 0,
                                }}
                              >
                                {item.current_rp != null
                                  ? `${formatThousands(item.current_rp)} RP`
                                  : '历史记录'}
                              </span>
                            </button>
                          );
                        })}
                      </>
                    )}

                    {filteredOnlineSuggestions.length > 0 && (
                      <>
                        <div className="search-section-head" role="presentation">
                          在线匹配玩家
                        </div>
                        {filteredOnlineSuggestions.map((s, offset) => {
                          const idx = matchedLocalItems.length + offset;
                          const isActive = activeSuggestionIdx === idx;
                          const tierZh = s.rank_name ? formatTierZh(s.rank_name) : null;
                          return (
                            <button
                              key={`online:${s.platform}-${s.profile_slug ?? s.player_uid ?? s.display_name}`}
                              id={`search-opt-${idx}`}
                              type="button"
                              role="option"
                              aria-selected={isActive}
                              aria-label={`${s.display_name} ${s.platform}${s.ladder_pos != null ? ` #${s.ladder_pos}` : ''}${tierZh ? ` ${tierZh}` : ''}${s.rp != null ? ` ${formatThousands(s.rp)} RP` : ''}`}
                              className={`search-suggestion-item ${isActive ? 'active' : ''}`}
                              onMouseDown={(e) => e.preventDefault()}
                              onMouseEnter={() => setActiveSuggestionIdx(idx)}
                              onClick={() => handleSelectSuggestion(s)}
                            >
                              <div
                                style={{
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: 2,
                                  minWidth: 0,
                                }}
                              >
                                <span
                                  style={{
                                    fontWeight: 700,
                                    fontSize: 13.5,
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {renderHighlightedMatch(s.display_name, trimmedQuery)}
                                </span>
                                <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                                  {s.ladder_pos != null
                                    ? `#${s.ladder_pos}`
                                    : tierZh ?? s.platform}
                                  {s.ladder_pos != null && tierZh ? ` · ${tierZh}` : ''}
                                  {s.legend ? ` · ${formatLegendName(s.legend)}` : ''}
                                </span>
                              </div>
                              <span
                                className="tabular"
                                style={{
                                  fontWeight: 700,
                                  fontSize: 13,
                                  color: 'var(--pred-gold)',
                                  flexShrink: 0,
                                }}
                              >
                                {s.rp != null ? `${formatThousands(s.rp)} RP` : s.platform}
                              </span>
                            </button>
                          );
                        })}
                      </>
                    )}
                  </div>
                )}
              </div>

              <button type="submit" className="btn btn-primary">
                {isLoading ? '查询中…' : '查询'}
              </button>
            </div>
          </form>

          <button
            type="button"
            className="health-trigger"
            onClick={() => setHealthOpen(true)}
            title="查看实时数据源与本机 API Key 状态"
          >
            <span className={`dot ${overallHealthDot}`} />
            <span>{apiKeyStatus?.configured ? 'API 已就绪' : '来源状态'}</span>
          </button>
        </header>

        <main className="main-scroll">
          {toast && (
            <div className="banner" role="status" aria-live="polite">
              <span>{toast}</span>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setToast(null)}>
                知道了
              </button>
            </div>
          )}

          {storageStatus?.degraded_in_memory && (
            <div className="banner banner-warn" role="alert">
              <span>本地历史数据库暂时不可用，已切换至内存模式并保留原文件。</span>
            </div>
          )}

          {inputError && (
            <div className="banner banner-error" role="alert">
              <span>{inputError}</span>
            </div>
          )}

          {isPureDigitsInNameMode && (
            <div className="banner">
              <span>检测到长串纯数字，点击切换按数字 UID 精准查询：</span>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => setKind('als_profile_key')}
              >
                切换为数字 UID
              </button>
            </div>
          )}

          {isLoading && (
            <div className="banner" role="status" aria-live="polite">
              <span>{loadingLabel}</span>
              <button type="button" className="btn btn-sm" onClick={cancelInFlight}>
                取消 (Esc)
              </button>
            </div>
          )}

          {/* TAB 1: LIVE DASHBOARD OR PLAYER PROFILE */}
          {activeTab === 'search' && (
            <>
              {lookupError && (
                <section className="card" role="alert" aria-label="查询异常与恢复提示">
                  <div className="card-header" style={{ marginBottom: 8 }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: 15, color: 'var(--rp-neg)' }}>
                        {lookupError.code === 'ambiguous'
                          ? '找到多个可能的同名账号，请先选择'
                          : lookupError.code === 'not_found'
                            ? '未找到玩家'
                            : lookupError.code === 'rate_limited'
                              ? '请求频率受限，请稍候再试'
                              : lookupError.code === 'verification_required'
                                ? '需要有效本机 API Key 或鉴权'
                                : '在线查询未完成'}
                      </h3>
                      <p style={{ margin: '6px 0 0', color: 'var(--text-secondary)' }}>
                        {lookupError.message}
                      </p>
                    </div>
                  </div>

                  {lookupError.candidates.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                      {lookupError.candidates.map((c) => (
                        <div
                          key={`${c.source}-${c.profile_key}`}
                          style={{
                            padding: 10,
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--bg-elevated)',
                            border: '1px solid var(--border-subtle)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10,
                          }}
                        >
                          <div>
                            <strong>{c.display_name}</strong> · {c.platform} · {c.source_label} ·{' '}
                            <code className="mono">{c.profile_key}</code>
                            <div className="hint-text">
                              {c.rank ?? '段位未知'} · {formatThousands(c.current_rp)} RP · {c.note}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => void handleSelectCandidate(c)}
                          >
                            选择此账号
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        invalidateInFlightLookup();
                        setLookupError(null);
                        setSnapshot(null);
                      }}
                    >
                      返回总览
                    </button>
                    {trimmedQuery && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          void handleOpenExternal(
                            kind === 'ea_name' ? 'als_profile_name' : 'als_profile_uid',
                            trimmedQuery,
                          )
                        }
                      >
                        打开原站查看
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => setImportOpen(true)}
                    >
                      粘贴补录战绩
                    </button>
                  </div>
                </section>
              )}

              {snapshot ? (
                <ProfileView
                  snapshot={snapshot}
                  windowMode={windowMode}
                  onWindowModeChange={setWindowMode}
                  onSelectCard={setSelectedCard}
                  onSelectTeammate={onSelectPlayerName}
                  onBackToDashboard={() => {
                    invalidateInFlightLookup();
                    setSnapshot(null);
                    setLookupError(null);
                  }}
                  onRefresh={() => {
                    if (snapshot.player.source === 'apex_ranked') {
                      void executeLeaderboardLookup(
                        snapshot.apex_ranked_slug || snapshot.player.profile_key,
                        snapshot.player.display_name,
                        snapshot.player.platform,
                        true,
                      );
                    } else {
                      void executeLookup(
                        snapshot.player.profile_key,
                        /^\d+$/.test(snapshot.player.profile_key) ? 'als_profile_key' : 'ea_name',
                        snapshot.player.platform,
                        true,
                      );
                    }
                  }}
                  onTryAlsNameLookup={(name) => {
                    suppressSuggestRef.current = true;
                    searchSeqRef.current += 1;
                    setSuggestionsOpen(false);
                    setActiveSuggestionIdx(-1);
                    setKind('ea_name');
                    setQuery(name);
                    void executeLookup(name, 'ea_name', snapshot.player.platform, false);
                  }}
                  onOpenImport={() => setImportOpen(true)}
                  onOpenShare={() => setShareOpen(true)}
                  onOpenExternal={(target, id) => void handleOpenExternal(target, id)}
                  onCopyText={(text, label) => void handleCopyText(text, label)}
                  isLoading={isLoading}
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
                    onRefreshDashboard={() => void refreshDashboard(true)}
                    onSelectLeaderboardPlayer={handleSelectLeaderboardEntry}
                    onSelectPlayerName={onSelectPlayerName}
                    onLookupUid={(uid, plat) => {
                      suppressSuggestRef.current = true;
                      searchSeqRef.current += 1;
                      setSuggestionsOpen(false);
                      setActiveSuggestionIdx(-1);
                      setPlatform(plat);
                      setKind('als_profile_key');
                      setQuery(uid);
                      void executeLookup(uid, 'als_profile_key', plat, false);
                    }}
                    onOpenRecent={(entry) => void handleOpenRecent(entry)}
                    onGoLeaderboard={() => setActiveTab('leaderboard')}
                    onGoLobbies={() => setActiveTab('lobbies')}
                    onGoRotation={() => setActiveTab('rotation')}
                    onGoSettings={() => setActiveTab('settings')}
                    onOpenImport={() => setImportOpen(true)}
                  />
                )
              )}
            </>
          )}

          {/* TAB 2: LIVE TOP 750 PREDATOR LEADERBOARD */}
          {activeTab === 'leaderboard' && (
            <LeaderboardView
              api={api}
              onSelectPlayer={handleSelectLeaderboardEntry}
              onOpenExternal={(target?: OpenSourceTarget, id?: string | null) =>
                void handleOpenExternal(target ?? 'apex_ranked_lobbies', id ?? null)
              }
            />
          )}

          {/* TAB 3: LIVE PREDATOR LOBBIES & CONFIRMED SQUADS */}
          {activeTab === 'lobbies' && (
            <LobbiesView
              api={api}
              onSelectPlayerName={onSelectPlayerName}
              onOpenExternal={(target?: OpenSourceTarget, id?: string | null) =>
                void handleOpenExternal(target ?? 'apex_ranked_lobbies', id ?? null)
              }
            />
          )}

          {/* TAB 4: LIVE 4-QUEUE MAP ROTATION & EA SERVER STATUS */}
          {activeTab === 'rotation' && (
            <RotationView
              api={api}
              nowProvider={nowProvider}
              onOpenExternal={(target?: OpenSourceTarget, id?: string | null) =>
                void handleOpenExternal(target ?? 'als_current_map', id ?? null)
              }
            />
          )}

          {/* TAB 5: LOCAL RECENT & SAVED SNAPSHOTS */}
          {activeTab === 'history' && (
            <HistoryView
              recent={recentQueries}
              cachedSnapshots={cachedSnapshots}
              onOpenRecent={(entry) => void handleOpenRecent(entry)}
              onRemoveRecent={(id) => void handleRemoveRecent(id)}
              onOpenCached={(summary) => void handleOpenCached(summary)}
              onOpenImport={() => setImportOpen(true)}
            />
          )}

          {/* TAB 6: SETTINGS & LOCAL API KEY */}
          {activeTab === 'settings' && (
            <SettingsView
              settings={settings}
              apiKeyStatus={apiKeyStatus}
              storageStatus={storageStatus}
              onUpdateSettings={handleUpdateSettings}
              onSaveApiKey={handleSaveApiKey}
              onClearApiKey={handleClearApiKey}
              onClearData={handleClearData}
              onOpenApiPortal={() => void handleOpenExternal('als_api_portal', null)}
            />
          )}
        </main>
      </div>

      {/* Drawers & Modals */}
      <MatchDrawer
        card={selectedCard}
        snapshot={snapshot}
        onClose={() => setSelectedCard(null)}
      />

      <ProviderHealthModal
        open={healthOpen}
        items={providerHealth}
        onClose={() => setHealthOpen(false)}
        onOpenExternal={(target) => void handleOpenExternal(target, null)}
      />

      <ImportModal
        open={importOpen}
        api={api}
        initialDisplayName={snapshot?.player.display_name ?? ''}
        initialProfileKey={
          snapshot && /^\d+$/.test(snapshot.player.profile_key)
            ? snapshot.player.profile_key
            : ''
        }
        initialRank={snapshot?.rank ?? ''}
        initialCurrentRp={snapshot?.current_rp ?? null}
        onClose={() => setImportOpen(false)}
        onImported={(imported) => {
          invalidateInFlightLookup();
          setActiveTab('search');
          setSnapshot(imported);
          setLookupError(null);
          setWindowMode('recent5');
          void refreshLocalLists();
          notify(`已保存“${imported.player.display_name}”的手动导入快照。`);
        }}
      />

      <ShareModal
        open={shareOpen}
        api={api}
        snapshot={snapshot}
        defaultAnonymous={settings.default_anonymous_share}
        windowMode={windowMode}
        onWindowModeChange={setWindowMode}
        onClose={() => setShareOpen(false)}
        onNotify={notify}
      />
    </div>
  );
}

export default App;
