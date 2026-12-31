use std::path::{Component, Path, PathBuf, Prefix};
use std::sync::Arc;

use base64::Engine;
use tauri::State;
use url::Url;

use crate::domain::{
    AppSettings, CachedSnapshotSummary, ClearResult, ClearScope, DataNamespace,
    ImportConfirmRequest, ImportPreviewRequest, ImportPreviewResult, LeaderboardPage,
    LiveLobbiesSnapshot, LookupRequest, MapRotationSnapshot, OpenSourceRequest, Platform,
    PredatorCapSnapshot, ProviderHealth, RecentQueryEntry, RotationMode, SaveSharePngRequest,
    SaveSharePngResult, SearchSuggestion, ServerStatusSnapshot, ShareReport, ShareReportRequest,
    Snapshot, SourceId,
};
use crate::error::{AppError, ErrorCode};
use crate::key_store::ApiKeyStatus;
use crate::service::ApexDeskService;

const MAX_PNG_BYTES: usize = 8 * 1024 * 1024;
const MAX_PNG_PATH_CHARS: usize = 512;
const MAX_REQUEST_ID_CHARS: usize = 64;
const MAX_PROFILE_KEY_CHARS: usize = 128;
const MAX_RECENT_ID_CHARS: usize = 256;

const ALLOWED_OPEN_SOURCE_HOSTS: &[&str] = &[
    "apexlegendsstatus.com",
    "www.veryapex.com",
    "apex.tracker.gg",
    "apexranked.com",
    "portal.apexlegendsapi.com",
];

fn validate_bounded_str(raw: &str, max_chars: usize, err_msg: &str) -> Result<String, AppError> {
    if raw.chars().any(char::is_control) {
        return Err(AppError::invalid_input(err_msg));
    }
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().count() > max_chars {
        return Err(AppError::invalid_input(err_msg));
    }
    Ok(trimmed.to_string())
}

fn validate_save_png_path(raw: &str) -> Result<PathBuf, AppError> {
    if raw.chars().any(|c| c == '\0' || c.is_control()) {
        return Err(AppError::invalid_input("请选择有效的 .png 保存路径。"));
    }
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().count() > MAX_PNG_PATH_CHARS {
        return Err(AppError::invalid_input("请选择有效的 .png 保存路径。"));
    }

    if trimmed.starts_with(r"\\") || trimmed.starts_with("//") || trimmed.starts_with(r"\??\") {
        return Err(AppError::invalid_input(
            "不允许使用网络共享或设备路径保存战报图片。",
        ));
    }

    let path = Path::new(trimmed);
    if !path.is_absolute() {
        return Err(AppError::invalid_input(
            "战报图片保存路径必须为本地绝对路径。",
        ));
    }

    for comp in path.components() {
        match comp {
            Component::ParentDir => {
                return Err(AppError::invalid_input("保存路径不允许包含上级目录跳转。"));
            }
            Component::Prefix(prefix) if !matches!(prefix.kind(), Prefix::Disk(_)) => {
                return Err(AppError::invalid_input("仅允许保存到本地磁盘绝对路径。"));
            }
            _ => {}
        }
    }

    let has_png_ext = path
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("png"));
    let has_stem = path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .is_some_and(|stem| !stem.is_empty());

    if !has_png_ext || !has_stem {
        return Err(AppError::invalid_input("请选择有效的 .png 保存路径。"));
    }

    Ok(path.to_path_buf())
}

fn validate_open_source_url(raw_url: &str) -> Result<String, AppError> {
    let parsed =
        Url::parse(raw_url).map_err(|_| AppError::invalid_input("外部来源地址格式无效。"))?;
    if parsed.scheme() != "https" {
        return Err(AppError::invalid_input("拒绝打开非 HTTPS 外部地址。"));
    }
    if !parsed.username().is_empty() || parsed.password().is_some() || parsed.port().is_some() {
        return Err(AppError::invalid_input(
            "拒绝打开包含非法凭据或端口的外部地址。",
        ));
    }
    let Some(host) = parsed.host_str() else {
        return Err(AppError::invalid_input("外部来源地址缺少主机名。"));
    };
    let lower_host = host.to_ascii_lowercase();
    if !ALLOWED_OPEN_SOURCE_HOSTS.contains(&lower_host.as_str()) {
        return Err(AppError::invalid_input(
            "目标主机不在允许打开的来源白名单中。",
        ));
    }
    Ok(parsed.into())
}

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
    let valid_request_id =
        validate_bounded_str(&request_id, MAX_REQUEST_ID_CHARS, "请求标识无效，请重试。")?;
    state
        .service
        .lookup_leaderboard_player(profile_slug, platform, valid_request_id, refresh)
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
pub async fn list_recent(state: State<'_, AppState>) -> Result<Vec<RecentQueryEntry>, AppError> {
    state.service.list_recent().await
}

#[tauri::command]
pub async fn remove_recent(
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<RecentQueryEntry>, AppError> {
    let valid_id = validate_bounded_str(&id, MAX_RECENT_ID_CHARS, "最近记录标识无效。")?;
    state.service.remove_recent(valid_id).await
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
    let valid_profile_key =
        validate_bounded_str(&profile_key, MAX_PROFILE_KEY_CHARS, "缓存档案标识无效。")?;
    state
        .service
        .load_cached(
            namespace,
            source,
            platform,
            valid_profile_key,
            season,
            split,
        )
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
    state.service.preview_import(request).await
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
    let path = validate_save_png_path(&request.path)?;
    let png_base64 = request.png_base64;

    let len = tokio::task::spawn_blocking(move || -> Result<usize, AppError> {
        let cleaned_b64 = png_base64
            .strip_prefix("data:image/png;base64,")
            .unwrap_or(&png_base64);

        if cleaned_b64.len() > (MAX_PNG_BYTES * 4 / 3) + 4 {
            return Err(AppError::invalid_input("战报图片超过 8 MiB 大小限制。"));
        }

        let bytes = base64::engine::general_purpose::STANDARD
            .decode(cleaned_b64)
            .map_err(|_| AppError::invalid_input("战报图片编码无效。"))?;

        if bytes.len() < 8 || &bytes[..8] != b"\x89PNG\r\n\x1a\n" || bytes.len() > MAX_PNG_BYTES {
            return Err(AppError::invalid_input("仅允许保存合法的 PNG 战报图片。"));
        }

        let len = bytes.len();
        std::fs::write(&path, &bytes).map_err(|_| {
            AppError::new(
                ErrorCode::StorageError,
                "写入所选 PNG 文件失败，请检查目标目录写入权限。",
            )
        })?;
        Ok(len)
    })
    .await
    .map_err(|_| AppError::new(ErrorCode::StorageError, "保存战报图片任务异常。"))??;

    Ok(SaveSharePngResult {
        saved: true,
        bytes_written: len,
    })
}

#[tauri::command]
pub async fn open_source(request: OpenSourceRequest) -> Result<(), AppError> {
    let url = request.build_allowed_url()?;
    let verified_url = validate_open_source_url(&url)?;
    tokio::task::spawn_blocking(move || open_url_in_system_browser(&verified_url))
        .await
        .map_err(|_| AppError::new(ErrorCode::Offline, "启动系统浏览器任务异常。"))?
}

fn open_url_in_system_browser(url: &str) -> Result<(), AppError> {
    #[cfg(target_os = "windows")]
    {
        let system_root = std::env::var_os("SystemRoot")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
        let rundll = system_root.join("System32").join("rundll32.exe");
        std::process::Command::new(rundll)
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::OpenSourceTarget;

    #[test]
    fn validate_save_png_path_enforces_security_boundaries() {
        #[cfg(windows)]
        let valid_paths = [
            r"C:\Users\alice\Desktop\apex_report.png",
            r"D:\Exports\战报_S31.PNG",
            "C:/Users/alice/reports/match.png",
        ];
        #[cfg(not(windows))]
        let valid_paths = ["/tmp/apex_report.png", "/var/tmp/report.PNG"];

        for ok in valid_paths {
            let parsed = validate_save_png_path(ok).unwrap_or_else(|e| {
                panic!("expected valid path {ok:?}, got err: {e}");
            });
            assert!(parsed.is_absolute());
        }

        let too_long = if cfg!(windows) {
            format!(r"C:\{}\report.png", "a".repeat(510))
        } else {
            format!("/{}/report.png", "a".repeat(510))
        };

        let invalid_paths = [
            "",
            "   ",
            "relative.png",
            r"sub\report.png",
            r"C:relative.png",
            r"\root_relative.png",
            r"\\server\share\report.png",
            "//server/share/report.png",
            r"\\?\C:\Users\alice\report.png",
            r"\\.\C:\Users\alice\report.png",
            r"\\.\COM1.png",
            r"\??\C:\Users\alice\report.png",
            r"C:\Users\alice\..\secret.png",
            "/tmp/../secret.png",
            r"C:\Users\alice\report.jpg",
            r"C:\Users\alice\report.png.exe",
            r"C:\Users\alice\.png",
            "/tmp/.png",
            "/tmp/report.txt",
            "C:\\Users\\alice\\bad\0.png",
            "C:\\Users\\alice\\bad\n.png",
            "/tmp/bad\x07.png",
            too_long.as_str(),
        ];

        for bad in invalid_paths {
            let err = validate_save_png_path(bad).unwrap_err();
            assert_eq!(
                err.code,
                ErrorCode::InvalidInput,
                "expected InvalidInput for {bad:?}"
            );
        }
    }

    #[test]
    fn validate_open_source_url_matches_all_allowed_targets_and_blocks_others() {
        let requests = [
            OpenSourceRequest {
                target: OpenSourceTarget::AlsProfileName,
                platform: Platform::Pc,
                identifier: Some("AcePlayer".into()),
            },
            OpenSourceRequest {
                target: OpenSourceTarget::AlsProfileUid,
                platform: Platform::Pc,
                identifier: Some("1004612662532".into()),
            },
            OpenSourceRequest {
                target: OpenSourceTarget::AlsMatchHistory,
                platform: Platform::Pc,
                identifier: Some("1004612662532".into()),
            },
            OpenSourceRequest {
                target: OpenSourceTarget::AlsSquad,
                platform: Platform::Pc,
                identifier: Some("1004612662532".into()),
            },
            OpenSourceRequest {
                target: OpenSourceTarget::VeryApexProfile,
                platform: Platform::Pc,
                identifier: Some("1004612662532".into()),
            },
            OpenSourceRequest {
                target: OpenSourceTarget::AlsCurrentMap,
                platform: Platform::Pc,
                identifier: None,
            },
            OpenSourceRequest {
                target: OpenSourceTarget::AlsRankedMap,
                platform: Platform::Pc,
                identifier: None,
            },
            OpenSourceRequest {
                target: OpenSourceTarget::TrackerHome,
                platform: Platform::Pc,
                identifier: None,
            },
            OpenSourceRequest {
                target: OpenSourceTarget::ApexRankedLobbies,
                platform: Platform::Pc,
                identifier: None,
            },
            OpenSourceRequest {
                target: OpenSourceTarget::ApexRankedPlayer,
                platform: Platform::Pc,
                identifier: Some("PredAce~pc-1111".into()),
            },
            OpenSourceRequest {
                target: OpenSourceTarget::AlsApiPortal,
                platform: Platform::Pc,
                identifier: None,
            },
        ];

        for req in requests {
            let built = req.build_allowed_url().unwrap();
            assert!(
                validate_open_source_url(&built).is_ok(),
                "expected allowed URL {built}"
            );
        }

        for bad in [
            "http://apexranked.com/lobbies",
            "file:///C:/Windows/System32/calc.exe",
            "javascript:alert(1)",
            "https://evil.example/phish",
            "https://apexranked.com.evil.com/",
            "https://user:pass@apexranked.com/",
            "https://apexranked.com:8443/lobbies",
        ] {
            assert!(
                validate_open_source_url(bad).is_err(),
                "expected rejection for {bad}"
            );
        }
    }

    #[test]
    fn validate_bounded_str_enforces_bounds_and_control_chars() {
        assert_eq!(
            validate_bounded_str("  req-123  ", 64, "err").unwrap(),
            "req-123"
        );
        assert!(validate_bounded_str("", 64, "err").is_err());
        assert!(validate_bounded_str("   ", 64, "err").is_err());
        assert!(validate_bounded_str("bad\nid", 64, "err").is_err());
        assert!(validate_bounded_str("bad\0id", 64, "err").is_err());
        assert!(validate_bounded_str(&"x".repeat(65), 64, "err").is_err());
    }
}
