pub mod commands;
pub mod domain;
pub mod error;
pub mod key_store;
pub mod metrics;
pub mod providers;
pub mod service;
pub mod store;

use std::path::PathBuf;
use std::sync::Arc;

use tauri::Manager;

use crate::commands::AppState;
use crate::key_store::ApiKeyStore;
use crate::service::ApexDeskService;
use crate::store::Store;

fn resolve_app_dir(app_data_dir: Option<PathBuf>) -> PathBuf {
    if let Some(dir) = app_data_dir {
        return dir;
    }
    if let Some(proj) = directories::ProjectDirs::from("com", "dxcqaq", "ApexDesk") {
        return proj.data_local_dir().to_path_buf();
    }
    PathBuf::from(".")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let app_dir = resolve_app_dir(app.path().app_data_dir().ok());
            let db_path = app_dir.join("apexdesk.sqlite");
            let store = Store::open_or_fallback(db_path);
            let key_store = ApiKeyStore::new(app_dir);
            let service = ApexDeskService::new(store, key_store)
                .expect("failed to initialize ApexDeskService");
            app.manage(AppState {
                service: Arc::new(service),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::lookup_player,
            commands::lookup_leaderboard_player,
            commands::get_leaderboard,
            commands::get_live_lobbies,
            commands::search_players,
            commands::get_server_status,
            commands::get_predator_cap,
            commands::get_all_rotations,
            commands::get_api_key_status,
            commands::save_api_key,
            commands::clear_api_key,
            commands::list_sample_profiles,
            commands::list_recent,
            commands::remove_recent,
            commands::load_cached,
            commands::list_cached_snapshots,
            commands::preview_import,
            commands::confirm_import,
            commands::get_rotation,
            commands::clear_local_data,
            commands::get_settings,
            commands::update_settings,
            commands::get_provider_health,
            commands::get_storage_status,
            commands::build_share_report,
            commands::save_share_png,
            commands::open_source,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ApexDesk application");
}
