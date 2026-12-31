import { createElement, Fragment, type ReactNode } from 'react';

import type {
  CachedSnapshotSummary,
  DataNamespace,
  LookupKind,
  Platform,
  RecentQueryEntry,
  SourceId,
} from '../../api/types';

export const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
export const DISALLOWED_QUERY_RE = /[\\/?#]|:\/\//;
export const UID_RE = /^\d{1,32}$/;
export const PURE_DIGITS_RE = /^\d+$/;
export const LONG_DIGITS_RE = /^\d{8,}$/;

export type QueryKind = LookupKind;

export interface LocalRecallItem {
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
  /** Precomputed lowercase, non-empty fields for zero-allocation keystroke matching. */
  searchFields: string[];
  entry?: RecentQueryEntry;
  cached?: CachedSnapshotSummary;
}

function buildSearchFields(displayName: string, query: string, profileKey: string): string[] {
  const fields: string[] = [];
  const d = displayName.trim().toLowerCase();
  if (d) fields.push(d);
  const q = query.trim().toLowerCase();
  if (q && q !== d) fields.push(q);
  const p = profileKey.trim().toLowerCase();
  if (p && p !== d && p !== q) fields.push(p);
  return fields;
}

export function buildLocalRecallPool(
  recentQueries: RecentQueryEntry[],
  cachedSnapshots: CachedSnapshotSummary[],
): LocalRecallItem[] {
  const pool: LocalRecallItem[] = [];
  const seenProfileKeys = new Set<string>();
  const seenDisplayNames = new Set<string>();

  for (let i = 0; i < recentQueries.length; i++) {
    const r = recentQueries[i]!;
    const pkLower = r.profile_key.trim().toLowerCase();
    const dnLower = r.display_name.trim().toLowerCase();
    const pkKey = `${r.platform}:${pkLower}`;
    const dnKey = dnLower ? `${r.platform}:${dnLower}` : '';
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
      searchFields: buildSearchFields(r.display_name, r.query, r.profile_key),
      entry: r,
    });
  }

  for (let i = 0; i < cachedSnapshots.length; i++) {
    const c = cachedSnapshots[i]!;
    const pkLower = c.profile_key.trim().toLowerCase();
    const dnLower = c.display_name.trim().toLowerCase();
    const pkKey = `${c.platform}:${pkLower}`;
    const dnKey = dnLower ? `${c.platform}:${dnLower}` : '';
    if (seenProfileKeys.has(pkKey) || (dnKey && seenDisplayNames.has(dnKey))) {
      continue;
    }
    seenProfileKeys.add(pkKey);
    if (dnKey) seenDisplayNames.add(dnKey);
    const isUid = PURE_DIGITS_RE.test(c.profile_key.trim());
    const queryVal = isUid ? c.profile_key : c.display_name;
    pool.push({
      id: c.composite_key,
      display_name: c.display_name,
      query: queryVal,
      profile_key: c.profile_key,
      platform: c.platform,
      kind: isUid ? 'als_profile_key' : 'ea_name',
      rank: c.rank,
      current_rp: c.current_rp,
      source: c.source,
      namespace: c.namespace,
      searchFields: buildSearchFields(c.display_name, queryVal, c.profile_key),
      cached: c,
    });
  }

  return pool;
}

export function renderHighlightedMatch(text: string, term: string): ReactNode {
  const needle = term.trim().toLowerCase();
  if (!needle) return text;
  const idx = text.toLowerCase().indexOf(needle);
  if (idx < 0) return text;
  const end = idx + needle.length;
  return createElement(
    Fragment,
    null,
    text.slice(0, idx),
    createElement('mark', { className: 'search-hl' }, text.slice(idx, end)),
    text.slice(end),
  );
}

export function scoreLocalRecallMatch(item: LocalRecallItem, needle: string): number {
  let best = -1;
  const fields = item.searchFields;
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i]!;
    if (field === needle) return 0;
    if (field.startsWith(needle)) {
      best = best === -1 ? 1 : Math.min(best, 1);
    } else if (field.includes(needle)) {
      best = best === -1 ? 2 : Math.min(best, 2);
    }
  }
  return best;
}

export function validateClientInput(query: string, kind: LookupKind): string | null {
  const trimmed = query.trim();
  if (!trimmed) return '请输入玩家 EA ID 或数字 UID 后再查询。';
  if (trimmed.length > 64) return '输入长度不能超过 64 个字符。';
  if (CONTROL_CHAR_RE.test(trimmed)) return '输入不能包含控制字符。';
  if (DISALLOWED_QUERY_RE.test(trimmed)) {
    return '仅接受玩家昵称或数字 UID，不接受链接或路径分隔符。';
  }
  if ((kind === 'als_profile_key' || kind === 'verified_uid') && !UID_RE.test(trimmed)) {
    return '数字 UID 仅支持 0–9；若查询昵称请切换为 EA ID。';
  }
  return null;
}
