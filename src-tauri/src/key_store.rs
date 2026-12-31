use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::error::{AppError, ErrorCode};

const KEY_FILENAME: &str = "als-api.key";
const ENV_KEY_NAME: &str = "APEXDESK_ALS_API_KEY";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ApiKeyStatus {
    pub configured: bool,
    pub masked_hint: Option<String>,
    pub source: String,
}

/// Manages the local ALS API key strictly outside the git repository
/// (stored in OS app data dir or read from environment variable).
/// Raw keys are NEVER serialized back to the frontend or written to logs.
pub struct ApiKeyStore {
    key_path: PathBuf,
    cached: Mutex<Option<String>>,
}

impl ApiKeyStore {
    pub fn new(app_data_dir: PathBuf) -> Self {
        let key_path = app_data_dir.join(KEY_FILENAME);
        let initial = load_key_from_disk(&key_path);
        Self {
            key_path,
            cached: Mutex::new(initial),
        }
    }

    pub fn in_memory_empty() -> Self {
        Self {
            key_path: PathBuf::new(),
            cached: Mutex::new(None),
        }
    }

    pub fn get_key(&self) -> Option<String> {
        if let Ok(guard) = self.cached.lock() {
            if let Some(ref k) = *guard {
                if !k.is_empty() {
                    return Some(k.clone());
                }
            }
        }
        std::env::var(ENV_KEY_NAME)
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
    }

    pub fn status(&self) -> ApiKeyStatus {
        if let Ok(guard) = self.cached.lock() {
            if let Some(ref k) = *guard {
                if !k.is_empty() {
                    return ApiKeyStatus {
                        configured: true,
                        masked_hint: Some(mask_key(k)),
                        source: "local_appdata".into(),
                    };
                }
            }
        }
        if let Ok(env_k) = std::env::var(ENV_KEY_NAME) {
            let trimmed = env_k.trim();
            if !trimmed.is_empty() {
                return ApiKeyStatus {
                    configured: true,
                    masked_hint: Some(mask_key(trimmed)),
                    source: "environment".into(),
                };
            }
        }
        ApiKeyStatus {
            configured: false,
            masked_hint: None,
            source: "none".into(),
        }
    }

    pub fn save_key(&self, raw_key: &str) -> Result<ApiKeyStatus, AppError> {
        let trimmed = raw_key.trim_start_matches('\u{feff}').trim();
        if trimmed.len() < 12
            || trimmed.len() > 128
            || !trimmed
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            return Err(AppError::invalid_input(
                "API Key 格式无效（需为 12–128 位字母/数字）。",
            ));
        }
        if let Some(parent) = self.key_path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent).map_err(|_| {
                    AppError::new(ErrorCode::StorageError, "无法创建本地密钥保存目录。")
                })?;
            }
        }
        if !self.key_path.as_os_str().is_empty() {
            std::fs::write(&self.key_path, trimmed).map_err(|_| {
                AppError::new(ErrorCode::StorageError, "写入本地 API Key 文件失败。")
            })?;
        }
        if let Ok(mut guard) = self.cached.lock() {
            *guard = Some(trimmed.to_string());
        }
        Ok(self.status())
    }

    pub fn clear_key(&self) -> Result<ApiKeyStatus, AppError> {
        if !self.key_path.as_os_str().is_empty() && self.key_path.exists() {
            std::fs::remove_file(&self.key_path).map_err(|_| {
                AppError::new(ErrorCode::StorageError, "移除本地 API Key 文件失败。")
            })?;
        }
        if let Ok(mut guard) = self.cached.lock() {
            *guard = None;
        }
        Ok(self.status())
    }
}

fn load_key_from_disk(path: &PathBuf) -> Option<String> {
    if path.as_os_str().is_empty() || !path.exists() {
        return None;
    }
    std::fs::read_to_string(path)
        .ok()
        .map(|s| s.trim_start_matches('\u{feff}').trim().to_string())
        .filter(|s| s.len() >= 12)
}

pub fn mask_key(key: &str) -> String {
    let chars: Vec<char> = key.chars().collect();
    if chars.len() <= 4 {
        "••••".to_string()
    } else {
        let tail: String = chars[chars.len() - 4..].iter().collect();
        format!("••••••••{tail}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn saves_masks_and_clears_key_without_leaking_plain_secret() {
        let dir = tempdir().unwrap();
        let store = ApiKeyStore::new(dir.path().to_path_buf());
        assert!(!store.status().configured);

        let st = store.save_key("testsecretkey1234567890abcd").unwrap();
        assert!(st.configured);
        assert_eq!(st.masked_hint.as_deref(), Some("••••••••abcd"));
        assert!(!st.masked_hint.unwrap().contains("testsecret"));

        let st2 = store.clear_key().unwrap();
        assert!(!st2.configured);
    }

    #[test]
    fn strips_utf8_bom_when_loading_key_from_disk() {
        let dir = tempdir().unwrap();
        let path = dir.path().join(KEY_FILENAME);
        std::fs::write(&path, "\u{feff}testbomkey1234567890beef\r\n").unwrap();

        let store = ApiKeyStore::new(dir.path().to_path_buf());
        assert_eq!(store.get_key().as_deref(), Some("testbomkey1234567890beef"));
        assert_eq!(store.status().masked_hint.as_deref(), Some("••••••••beef"));
    }
}
