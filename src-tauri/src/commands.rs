use std::path::PathBuf;
use std::sync::Arc;

use base64::Engine;
use tauri::State;

use crate::domain::{
    AppSettings, CachedSnapshotSummary, ClearResult, ClearScope, DataNamespace,
    ImportConfirmRequest, ImportPreviewRequest, ImportPreviewResult, LeaderboardPage,
    LiveLobbiesSnapshot, LookupRequest, MapRotationSnapshot, OpenSourceRequest, Platform,
    PredatorCapSnapshot, ProviderHealth, RecentQueryEntry, RotationMode, SampleCatalog,
    SaveSharePngRequest, SaveSharePngResult, SearchSuggestion, ServerStatusSnapshot, ShareReport,
    ShareReportRequest, Snapshot, SourceId,
};
use crate::error::{AppError, ErrorCode};
use crate::key_store::ApiKeyStatus;
use crate::service::ApexDeskService;

const MAX_PNG_BYTES: usize = 8 * 1024 * 1024;

pub struct AppState {
    pub service: Arc<ApexDeskService>,
}

#[tauri::command]
pub async fn lookup_player(
    state: State<'_, AppState>,
    request: LookupRequest,
) -> Result<Snapshot, AppError> {
    state.service.lookup_player(request).await
}

#[tauri::command]
pub async fn lookup_leaderboard_player(
    state: State<'_, AppState>,
    profile_slug: String,
    platform: Platform,
    request_id: String,
    refresh: bool,
) -> Result<Snapshot, AppError> {
    state
        .service
        .lookup_leaderboard_player(profile_slug, platform, request_id, refresh)
        .await
}

#[tauri::command]
pub async fn get_leaderboard(
    state: State<'_, AppState>,
    platform: Platform,
    page: u32,
    refresh: bool,
) -> Result<LeaderboardPage, AppError> {
    state.service.get_leaderboard(platform, page, refresh).await
}

#[tauri::command]
pub async fn get_live_lobbies(
    state: State<'_, AppState>,
    platform: Platform,
    refresh: bool,
) -> Result<LiveLobbiesSnapshot, AppError> {
    state.service.get_live_lobbies(platform, refresh).await
}

#[tauri::command]
pub async fn search_players(
    state: State<'_, AppState>,
    query: String,
    platform: Platform,
) -> Result<Vec<SearchSuggestion>, AppError> {
    state.service.search_players(query, platform).await
}

#[tauri::command]
pub async fn get_server_status(
    state: State<'_, AppState>,
    refresh: bool,
) -> Result<ServerStatusSnapshot, AppError> {
    state.service.get_server_status(refresh).await
}

#[tauri::command]
pub async fn get_predator_cap(
    state: State<'_, AppState>,
    refresh: bool,
) -> Result<PredatorCapSnapshot, AppError> {
    state.service.get_predator_cap(refresh).await
}

#[tauri::command]
pub async fn get_all_rotations(
    state: State<'_, AppState>,
    refresh: bool,
) -> Result<Vec<MapRotationSnapshot>, AppError> {
    state.service.get_all_rotations(refresh).await
}

#[tauri::command]
pub async fn get_api_key_status(state: State<'_, AppState>) -> Result<ApiKeyStatus, AppError> {
    Ok(state.service.get_api_key_status())
}

#[tauri::command]
pub async fn save_api_key(
    state: State<'_, AppState>,
    api_key: String,
) -> Result<ApiKeyStatus, AppError> {
    state.service.save_api_key(api_key).await
}

#[tauri::command]
pub async fn clear_api_key(state: State<'_, AppState>) -> Result<ApiKeyStatus, AppError> {
    state.service.clear_api_key().await
}

#[tauri::command]
pub async fn list_sample_profiles(state: State<'_, AppState>) -> Result<SampleCatalog, AppError> {
    Ok(state.service.list_sample_profiles())
}

#[tauri::command]
pub async fn list_recent(state: State<'_, AppState>) -> Result<Vec<RecentQueryEntry>, AppError> {
    state.service.list_recent().await
}

#[tauri::command]
pub async fn remove_recent(
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<RecentQueryEntry>, AppError> {
    state.service.remove_recent(id).await
}

#[tauri::command]
pub async fn load_cached(
    state: State<'_, AppState>,
    namespace: DataNamespace,
    source: SourceId,
    platform: Platform,
    profile_key: String,
    season: Option<u32>,
    split: Option<u32>,
) -> Result<Option<Snapshot>, AppError> {
    state
        .service
        .load_cached(namespace, source, platform, profile_key, season, split)
        .await
}

#[tauri::command]
pub async fn list_cached_snapshots(
    state: State<'_, AppState>,
) -> Result<Vec<CachedSnapshotSummary>, AppError> {
    state.service.list_cached_snapshots().await
}

#[tauri::command]
pub async fn preview_import(
    state: State<'_, AppState>,
    request: ImportPreviewRequest,
) -> Result<ImportPreviewResult, AppError> {
    state.service.preview_import(request)
}

#[tauri::command]
pub async fn confirm_import(
    state: State<'_, AppState>,
    request: ImportConfirmRequest,
) -> Result<Snapshot, AppError> {
    state.service.confirm_import(request).await
}

#[tauri::command]
pub async fn get_rotation(
    state: State<'_, AppState>,
    mode: RotationMode,
    refresh: bool,
) -> Result<MapRotationSnapshot, AppError> {
    state.service.get_rotation(mode, refresh).await
}

#[tauri::command]
pub async fn clear_local_data(
    state: State<'_, AppState>,
    scope: ClearScope,
) -> Result<ClearResult, AppError> {
    state.service.clear_local_data(scope).await
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, AppError> {
    state.service.get_settings().await
}

#[tauri::command]
pub async fn update_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, AppError> {
    state.service.update_settings(settings).await
}

#[tauri::command]
pub async fn get_provider_health(
    state: State<'_, AppState>,
) -> Result<Vec<ProviderHealth>, AppError> {
    Ok(state.service.provider_health().await)
}

#[tauri::command]
pub async fn get_storage_status(state: State<'_, AppState>) -> Result<StorageStatus, AppError> {
    Ok(StorageStatus {
        degraded_in_memory: state.service.store.degraded_in_memory,
        message: state.service.store.degraded_reason.clone(),
    })
}

#[derive(serde::Serialize)]
pub struct StorageStatus {
    pub degraded_in_memory: bool,
    pub message: Option<String>,
}

#[tauri::command]
pub async fn build_share_report(
    state: State<'_, AppState>,
    request: ShareReportRequest,
) -> Result<ShareReport, AppError> {
    state.service.build_share(request)
}

#[tauri::command]
pub async fn save_share_png(request: SaveSharePngRequest) -> Result<SaveSharePngResult, AppError> {
    let trimmed_path = request.path.trim();
    if trimmed_path.is_empty() || !trimmed_path.to_ascii_lowercase().ends_with(".png") {
        return Err(AppError::invalid_input("请选择有效的 .png 保存路径。"));
    }

    let cleaned_b64 = request
        .png_base64
        .strip_prefix("data:image/png;base64,")
        .unwrap_or(&request.png_base64);

    let bytes = base64::engine::general_purpose::STANDARD
        .decode(cleaned_b64)
        .map_err(|_| AppError::invalid_input("战报图片编码无效。"))?;

    if bytes.len() < 8 || &bytes[..8] != b"\x89PNG\r\n\x1a\n" || bytes.len() > MAX_PNG_BYTES {
        return Err(AppError::invalid_input("仅允许保存合法的 PNG 战报图片。"));
    }

    let path = PathBuf::from(trimmed_path);
    let len = bytes.len();
    tokio::task::spawn_blocking(move || std::fs::write(&path, &bytes))
        .await
        .map_err(|_| AppError::new(ErrorCode::StorageError, "保存战报图片任务异常。"))?
        .map_err(|_| {
            AppError::new(
                ErrorCode::StorageError,
                "写入所选 PNG 文件失败，请检查目标目录写入权限。",
            )
        })?;

    Ok(SaveSharePngResult {
        saved: true,
        bytes_written: len,
    })
}

#[tauri::command]
pub async fn open_source(request: OpenSourceRequest) -> Result<(), AppError> {
    let url = request.build_allowed_url()?;
    if !url.starts_with("https://") {
        return Err(AppError::invalid_input("拒绝打开非 HTTPS 外部地址。"));
    }
    open_url_in_system_browser(&url)
}

fn open_url_in_system_browser(url: &str) -> Result<(), AppError> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", url])
            .spawn()
            .map_err(|_| AppError::new(ErrorCode::Offline, "无法启动系统浏览器打开来源页。"))?;
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(url)
            .spawn()
            .map_err(|_| AppError::new(ErrorCode::Offline, "无法启动系统浏览器打开来源页。"))?;
        Ok(())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map_err(|_| AppError::new(ErrorCode::Offline, "无法启动系统浏览器打开来源页。"))?;
        Ok(())
    }
}
