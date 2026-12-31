import { invoke } from '@tauri-apps/api/core';

import type {
  ApiKeyStatus,
  AppError,
  AppSettings,
  CachedSnapshotSummary,
  ClearResult,
  ClearScope,
  DataNamespace,
  ImportConfirmRequest,
  ImportPreviewRequest,
  ImportPreviewResult,
  LeaderboardPage,
  LiveLobbiesSnapshot,
  LookupRequest,
  MapRotationSnapshot,
  OpenSourceRequest,
  Platform,
  PredatorCapSnapshot,
  ProviderHealth,
  RecentQueryEntry,
  RotationMode,
  SaveSharePngRequest,
  SaveSharePngResult,
  SearchSuggestion,
  ServerStatusSnapshot,
  ShareReport,
  ShareReportRequest,
  Snapshot,
  SourceId,
  StorageStatus,
} from './types';

export interface ApexDeskApi {
  lookupPlayer(request: LookupRequest): Promise<Snapshot>;
  lookupLeaderboardPlayer(params: {
    profile_slug: string;
    platform: Platform;
    request_id: string;
    refresh: boolean;
  }): Promise<Snapshot>;
  searchPlayers(query: string, platform: Platform): Promise<SearchSuggestion[]>;
  getLiveLobbies(platform: Platform, refresh: boolean): Promise<LiveLobbiesSnapshot>;
  getServerStatus(refresh: boolean): Promise<ServerStatusSnapshot>;
  getLeaderboard(platform: Platform, page: number, refresh: boolean): Promise<LeaderboardPage>;
  getPredatorCap(refresh: boolean): Promise<PredatorCapSnapshot>;
  getAllRotations(refresh: boolean): Promise<MapRotationSnapshot[]>;
  getRotation(mode: RotationMode, refresh: boolean): Promise<MapRotationSnapshot>;
  getApiKeyStatus(): Promise<ApiKeyStatus>;
  saveApiKey(apiKey: string): Promise<ApiKeyStatus>;
  clearApiKey(): Promise<ApiKeyStatus>;
  listRecent(): Promise<RecentQueryEntry[]>;
  removeRecent(id: string): Promise<RecentQueryEntry[]>;
  loadCached(params: {
    namespace: DataNamespace;
    source: SourceId;
    platform: Platform;
    profile_key: string;
    season: number | null;
    split: number | null;
  }): Promise<Snapshot | null>;
  listCachedSnapshots(): Promise<CachedSnapshotSummary[]>;
  previewImport(request: ImportPreviewRequest): Promise<ImportPreviewResult>;
  confirmImport(request: ImportConfirmRequest): Promise<Snapshot>;
  clearLocalData(scope: ClearScope): Promise<ClearResult>;
  getSettings(): Promise<AppSettings>;
  updateSettings(settings: AppSettings): Promise<AppSettings>;
  getProviderHealth(): Promise<ProviderHealth[]>;
  getStorageStatus(): Promise<StorageStatus>;
  buildShareReport(request: ShareReportRequest): Promise<ShareReport>;
  chooseSavePngPath(defaultFilename: string): Promise<string | null>;
  saveSharePng(request: SaveSharePngRequest): Promise<SaveSharePngResult>;
  openSource(request: OpenSourceRequest): Promise<void>;
  copyToClipboard(text: string): Promise<void>;
}

const MISSING_RUNTIME_MSG =
  '当前未连接到桌面端 Rust 运行时，请在 ApexDesk 桌面窗口中运行。';

function isMissingTauriRuntime(): boolean {
  return typeof window !== 'undefined' && !('__TAURI_INTERNALS__' in window);
}

export function normalizeAppError(err: unknown): AppError {
  if (err && typeof err === 'object' && 'code' in err && 'message' in err) {
    const e = err as Partial<AppError>;
    return {
      code: e.code ?? 'offline',
      message: typeof e.message === 'string' && e.message.trim() ? e.message : '操作失败，请重试。',
      retry_after_s: typeof e.retry_after_s === 'number' ? e.retry_after_s : null,
      candidates: Array.isArray(e.candidates) ? e.candidates : [],
      cached_fallback: e.cached_fallback ?? null,
    };
  }
  if (typeof err === 'string' && err.trim()) {
    return {
      code: 'offline',
      message: err.trim(),
      retry_after_s: null,
      candidates: [],
      cached_fallback: null,
    };
  }
  if (err instanceof Error && err.message.trim()) {
    const missingRuntime = isMissingTauriRuntime() && err.message.includes('invoke');
    return {
      code: 'offline',
      message: missingRuntime ? MISSING_RUNTIME_MSG : err.message.trim(),
      retry_after_s: null,
      candidates: [],
      cached_fallback: null,
    };
  }
  return {
    code: 'offline',
    message: isMissingTauriRuntime() ? MISSING_RUNTIME_MSG : '操作失败，请重试。',
    retry_after_s: null,
    candidates: [],
    cached_fallback: null,
  };
}

export const tauriApi: ApexDeskApi = {
  async lookupPlayer(request) {
    try {
      return await invoke<Snapshot>('lookup_player', { request });
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async lookupLeaderboardPlayer(params) {
    try {
      return await invoke<Snapshot>('lookup_leaderboard_player', {
        profileSlug: params.profile_slug,
        platform: params.platform,
        requestId: params.request_id,
        refresh: params.refresh,
      });
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async searchPlayers(query, platform) {
    try {
      return await invoke<SearchSuggestion[]>('search_players', { query, platform });
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async getLiveLobbies(platform, refresh) {
    try {
      return await invoke<LiveLobbiesSnapshot>('get_live_lobbies', { platform, refresh });
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async getServerStatus(refresh) {
    try {
      return await invoke<ServerStatusSnapshot>('get_server_status', { refresh });
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async getLeaderboard(platform, page, refresh) {
    try {
      return await invoke<LeaderboardPage>('get_leaderboard', { platform, page, refresh });
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async getPredatorCap(refresh) {
    try {
      return await invoke<PredatorCapSnapshot>('get_predator_cap', { refresh });
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async getAllRotations(refresh) {
    try {
      return await invoke<MapRotationSnapshot[]>('get_all_rotations', { refresh });
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async getRotation(mode, refresh) {
    try {
      return await invoke<MapRotationSnapshot>('get_rotation', { mode, refresh });
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async getApiKeyStatus() {
    try {
      return await invoke<ApiKeyStatus>('get_api_key_status');
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async saveApiKey(apiKey) {
    try {
      return await invoke<ApiKeyStatus>('save_api_key', { apiKey });
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async clearApiKey() {
    try {
      return await invoke<ApiKeyStatus>('clear_api_key');
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async listRecent() {
    try {
      return await invoke<RecentQueryEntry[]>('list_recent');
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async removeRecent(id) {
    try {
      return await invoke<RecentQueryEntry[]>('remove_recent', { id });
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async loadCached(params) {
    try {
      return await invoke<Snapshot | null>('load_cached', {
        namespace: params.namespace,
        source: params.source,
        platform: params.platform,
        profileKey: params.profile_key,
        season: params.season,
        split: params.split,
      });
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async listCachedSnapshots() {
    try {
      return await invoke<CachedSnapshotSummary[]>('list_cached_snapshots');
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async previewImport(request) {
    try {
      return await invoke<ImportPreviewResult>('preview_import', { request });
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async confirmImport(request) {
    try {
      return await invoke<Snapshot>('confirm_import', { request });
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async clearLocalData(scope) {
    try {
      return await invoke<ClearResult>('clear_local_data', { scope });
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async getSettings() {
    try {
      return await invoke<AppSettings>('get_settings');
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async updateSettings(settings) {
    try {
      return await invoke<AppSettings>('update_settings', { settings });
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async getProviderHealth() {
    try {
      return await invoke<ProviderHealth[]>('get_provider_health');
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async getStorageStatus() {
    try {
      return await invoke<StorageStatus>('get_storage_status');
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async buildShareReport(request) {
    try {
      return await invoke<ShareReport>('build_share_report', { request });
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async chooseSavePngPath(defaultFilename) {
    try {
      const { save } = await import('@tauri-apps/plugin-dialog');
      const selected = await save({
        defaultPath: defaultFilename,
        filters: [{ name: 'PNG 战报图片', extensions: ['png'] }],
      });
      return typeof selected === 'string' && selected.length > 0 ? selected : null;
    } catch (err) {
      throw normalizeAppError(err);
    }
  },
  async saveSharePng(request) {
    try {
      return await invoke<SaveSharePngResult>('save_share_png', { request });
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async openSource(request) {
    try {
      await invoke<void>('open_source', { request });
    } catch (e) {
      throw normalizeAppError(e);
    }
  },
  async copyToClipboard(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return;
      }
      throw new Error('当前环境不支持剪贴板写入，请手动选中复制。');
    } catch (err) {
      throw normalizeAppError(err);
    }
  },
};
