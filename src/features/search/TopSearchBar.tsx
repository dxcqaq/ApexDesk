import {
  forwardRef,
  memo,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';

import type { ApexDeskApi } from '../../api/client';
import { formatLegendName, formatThousands, formatTierZh } from '../../api/legends';
import type {
  CachedSnapshotSummary,
  LookupKind,
  Platform,
  RecentQueryEntry,
  SearchSuggestion,
} from '../../api/types';
import {
  buildLocalRecallPool,
  LONG_DIGITS_RE,
  renderHighlightedMatch,
  scoreLocalRecallMatch,
  validateClientInput,
  type LocalRecallItem,
  type QueryKind,
} from './searchUtils';

type UnifiedDropdownItem =
  | { kind: 'local'; key: string; item: LocalRecallItem }
  | { kind: 'online'; key: string; item: SearchSuggestion };

export interface TopSearchBarSyncOptions {
  query?: string;
  kind?: QueryKind;
  platform?: Platform;
  clearInlineError?: boolean;
}

export interface TopSearchBarHandle {
  sync(next: TopSearchBarSyncOptions): void;
  focus(): void;
  isDropdownOpen(): boolean;
  closeDropdown(): void;
  getQuery(): string;
}

export interface TopSearchBarProps {
  api: ApexDeskApi;
  platform: Platform;
  kind: QueryKind;
  isLoading: boolean;
  hasInputError: boolean;
  apiKeyConfigured: boolean;
  recentQueries: RecentQueryEntry[];
  cachedSnapshots: CachedSnapshotSummary[];
  onPlatformChange: (platform: Platform) => void;
  onKindChange: (kind: QueryKind) => void;
  onPureDigitsModeChange: (isPureDigits: boolean) => void;
  onClearInputError: () => void;
  onSubmitLookup: (query: string, kind: QueryKind, platform: Platform) => void;
  onSelectLocalRecall: (item: LocalRecallItem) => void;
  onSelectOnlineSuggestion: (suggestion: SearchSuggestion) => void;
  onOpenHealth: () => void;
}

export const TopSearchBar = memo(
  forwardRef<TopSearchBarHandle, TopSearchBarProps>(function TopSearchBar(
    {
      api,
      platform,
      kind,
      isLoading,
      hasInputError,
      apiKeyConfigured,
      recentQueries,
      cachedSnapshots,
      onPlatformChange,
      onKindChange,
      onPureDigitsModeChange,
      onClearInputError,
      onSubmitLookup,
      onSelectLocalRecall,
      onSelectOnlineSuggestion,
      onOpenHealth,
    },
    ref,
  ) {
    const [query, setQuery] = useState('');
    const [onlineSuggestions, setOnlineSuggestions] = useState<SearchSuggestion[]>([]);
    const [suggestionsOpen, setSuggestionsOpen] = useState(false);
    const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(-1);

    const searchInputRef = useRef<HTMLInputElement | null>(null);
    const searchWrapRef = useRef<HTMLDivElement | null>(null);
    const searchSeqRef = useRef(0);
    const suppressSuggestRef = useRef(false);
    const queryRef = useRef(query);
    queryRef.current = query;

    // Deduplicated local recall pool with precomputed lowercase searchFields
    const localRecallPool = useMemo<LocalRecallItem[]>(
      () => buildLocalRecallPool(recentQueries, cachedSnapshots),
      [recentQueries, cachedSnapshots],
    );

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
      for (let i = 0; i < matchedLocalItems.length; i++) {
        const item = matchedLocalItems[i]!;
        list.push({ kind: 'local', key: `local:${item.id}`, item });
      }
      for (let i = 0; i < filteredOnlineSuggestions.length; i++) {
        const s = filteredOnlineSuggestions[i]!;
        list.push({
          kind: 'online',
          key: `online:${s.platform}:${s.profile_slug ?? s.player_uid ?? s.display_name}`,
          item: s,
        });
      }
      return list;
    }, [matchedLocalItems, filteredOnlineSuggestions]);

    const showDropdown = suggestionsOpen && dropdownItems.length > 0;
    const showDropdownRef = useRef(showDropdown);
    showDropdownRef.current = showDropdown;

    const isPureDigitsInNameMode = kind === 'ea_name' && LONG_DIGITS_RE.test(trimmedQuery);
    const prevPureDigitsRef = useRef(false);

    useEffect(() => {
      if (prevPureDigitsRef.current !== isPureDigitsInNameMode) {
        prevPureDigitsRef.current = isPureDigitsInNameMode;
        onPureDigitsModeChange(isPureDigitsInNameMode);
      }
    }, [isPureDigitsInNameMode, onPureDigitsModeChange]);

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

    // Cancel any in-flight search suggestion request on unmount
    useEffect(() => {
      return () => {
        searchSeqRef.current += 1;
      };
    }, []);

    // Debounced instant online player search suggestions (260ms) in EA ID mode
    useEffect(() => {
      const trimmed = query.trim();
      if (
        suppressSuggestRef.current ||
        kind !== 'ea_name' ||
        trimmed.length < 2 ||
        validateClientInput(trimmed, kind) !== null ||
        LONG_DIGITS_RE.test(trimmed)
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
          showDropdownRef.current = false;
          setSuggestionsOpen(false);
          setActiveSuggestionIdx(-1);
        }
      };
      document.addEventListener('pointerdown', onPointerDown);
      return () => document.removeEventListener('pointerdown', onPointerDown);
    }, [suggestionsOpen]);

    useImperativeHandle(
      ref,
      () => ({
        sync(next) {
          suppressSuggestRef.current = true;
          searchSeqRef.current += 1;
          showDropdownRef.current = false;
          setSuggestionsOpen(false);
          setActiveSuggestionIdx(-1);
          setOnlineSuggestions([]);
          if (next.query !== undefined) {
            queryRef.current = next.query;
            setQuery(next.query);
          }
          if (next.kind !== undefined) {
            onKindChange(next.kind);
          }
          if (next.platform !== undefined) {
            onPlatformChange(next.platform);
          }
          if (next.clearInlineError) {
            onClearInputError();
          }
        },
        focus() {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        },
        isDropdownOpen() {
          return showDropdownRef.current;
        },
        closeDropdown() {
          searchSeqRef.current += 1;
          showDropdownRef.current = false;
          setSuggestionsOpen(false);
          setActiveSuggestionIdx(-1);
        },
        getQuery() {
          return queryRef.current;
        },
      }),
      [onKindChange, onPlatformChange, onClearInputError],
    );

    const handleSubmit = (e: FormEvent) => {
      e.preventDefault();
      suppressSuggestRef.current = true;
      searchSeqRef.current += 1;
      showDropdownRef.current = false;
      setSuggestionsOpen(false);
      setActiveSuggestionIdx(-1);
      onSubmitLookup(query, kind, platform);
    };

    const handlePickLocal = (item: LocalRecallItem) => {
      suppressSuggestRef.current = true;
      searchSeqRef.current += 1;
      showDropdownRef.current = false;
      setSuggestionsOpen(false);
      setActiveSuggestionIdx(-1);
      setOnlineSuggestions([]);
      if (hasInputError) onClearInputError();
      onSelectLocalRecall(item);
    };

    const handlePickOnline = (s: SearchSuggestion) => {
      suppressSuggestRef.current = true;
      searchSeqRef.current += 1;
      showDropdownRef.current = false;
      setSuggestionsOpen(false);
      setActiveSuggestionIdx(-1);
      setOnlineSuggestions([]);
      if (hasInputError) onClearInputError();
      onSelectOnlineSuggestion(s);
    };

    const overallHealthDot = apiKeyConfigured ? 'dot-ok' : 'dot-partial';
    const localSectionTitle = trimmedQuery ? '本地查过的账号（智能匹配）' : '最近查过的账号';

    return (
      <header className="topbar">
        <form className="search-form" onSubmit={handleSubmit} noValidate>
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
                onPlatformChange(e.target.value as Platform);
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
                onKindChange(e.target.value as LookupKind);
                if (hasInputError) onClearInputError();
                showDropdownRef.current = false;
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
                    showDropdownRef.current = false;
                    setSuggestionsOpen(false);
                    setActiveSuggestionIdx(-1);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && showDropdown) {
                    e.preventDefault();
                    e.stopPropagation();
                    searchSeqRef.current += 1;
                    showDropdownRef.current = false;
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
                        handlePickLocal(chosen.item);
                      } else {
                        handlePickOnline(chosen.item);
                      }
                    }
                  }
                }}
                onChange={(e) => {
                  suppressSuggestRef.current = false;
                  const nextVal = e.target.value;
                  queryRef.current = nextVal;
                  setQuery(nextVal);
                  setSuggestionsOpen(true);
                  setActiveSuggestionIdx(-1);
                  if (hasInputError) onClearInputError();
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
                    queryRef.current = '';
                    setQuery('');
                    setOnlineSuggestions([]);
                    if (hasInputError) onClearInputError();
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
                        const displayLower = item.display_name.trim().toLowerCase();
                        const queryLower = item.query.trim().toLowerCase();
                        const profileLower = item.profile_key.trim().toLowerCase();
                        const showSubQuery = Boolean(item.query && queryLower !== displayLower);
                        const showProfileKey = Boolean(
                          item.profile_key &&
                            profileLower !== displayLower &&
                            profileLower !== queryLower,
                        );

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
                            onClick={() => handlePickLocal(item)}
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
                            onClick={() => handlePickOnline(s)}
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
          onClick={onOpenHealth}
          title="查看实时数据源与本机 API Key 状态"
        >
          <span className={`dot ${overallHealthDot}`} />
          <span>{apiKeyConfigured ? 'API 已就绪' : '来源状态'}</span>
        </button>
      </header>
    );
  }),
);

TopSearchBar.displayName = 'TopSearchBar';
