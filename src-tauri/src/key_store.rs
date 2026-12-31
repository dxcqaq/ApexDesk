use std::fmt;
use std::fs::OpenOptions;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{compiler_fence, Ordering};
use std::sync::{Mutex, MutexGuard};

use serde::{Deserialize, Serialize};

use crate::error::{AppError, ErrorCode};

const KEY_FILENAME: &str = "als-api.key";
const ENV_KEY_NAME: &str = "APEXDESK_ALS_API_KEY";
const DPAPI_PREFIX: &str = "dpapi:";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ApiKeyStatus {
    pub configured: bool,
    pub masked_hint: Option<String>,
    pub source: String,
}

/// Validates ALS API key syntax: 12..=128 ASCII `[A-Za-z0-9_-]`.
pub(crate) fn is_valid_api_key(s: &str) -> bool {
    (12..=128).contains(&s.len())
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn clean_key_slice(raw: &str) -> &str {
    raw.trim().trim_start_matches('\u{feff}').trim()
}

fn is_valid_trimmed_key(raw: &str) -> bool {
    is_valid_api_key(clean_key_slice(raw))
}

fn clean_and_validate_key(raw: &str) -> Option<String> {
    let trimmed = clean_key_slice(raw);
    if is_valid_api_key(trimmed) {
        Some(trimmed.to_string())
    } else {
        None
    }
}

fn lock_unpoisoned<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn zeroize_bytes(bytes: &mut [u8]) {
    for b in bytes.iter_mut() {
        // SAFETY: `b` is a valid, aligned, uniquely borrowed mutable reference to initialized `u8`.
        unsafe {
            std::ptr::write_volatile(b, 0);
        }
    }
    compiler_fence(Ordering::SeqCst);
}

fn zeroize_string(mut s: String) {
    // SAFETY: Overwriting UTF-8 bytes with 0x00 preserves valid UTF-8.
    let bytes = unsafe { s.as_bytes_mut() };
    zeroize_bytes(bytes);
}

#[cfg(windows)]
mod dpapi {
    use std::ffi::c_void;
    use std::ptr;

    use base64::engine::general_purpose::STANDARD;
    use base64::Engine;

    use super::{zeroize_bytes, DPAPI_PREFIX};

    const CRYPTPROTECT_UI_FORBIDDEN: u32 = 0x1;

    #[repr(C)]
    struct DataBlob {
        cb_data: u32,
        pb_data: *mut u8,
    }

    #[link(name = "crypt32")]
    extern "system" {
        fn CryptProtectData(
            p_data_in: *const DataBlob,
            sz_data_descr: *const u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *const c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;

        fn CryptUnprotectData(
            p_data_in: *const DataBlob,
            ppsz_data_descr: *mut *mut u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *const c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(h_mem: *mut c_void) -> *mut c_void;
    }

    struct LocalMemGuard {
        ptr: *mut u8,
        len: usize,
        zeroize_on_drop: bool,
    }

    impl Drop for LocalMemGuard {
        fn drop(&mut self) {
            if !self.ptr.is_null() {
                if self.zeroize_on_drop && self.len > 0 {
                    // SAFETY: `self.ptr` points to `self.len` valid bytes allocated by DPAPI.
                    let slice = unsafe { std::slice::from_raw_parts_mut(self.ptr, self.len) };
                    zeroize_bytes(slice);
                }
                // SAFETY: `self.ptr` was allocated by `CryptProtectData` / `CryptUnprotectData`
                // and must be freed via `LocalFree`.
                unsafe {
                    LocalFree(self.ptr.cast::<c_void>());
                }
            }
        }
    }

    pub(super) fn protect(plaintext: &[u8]) -> Option<String> {
        let cb_data = u32::try_from(plaintext.len()).ok()?;
        let in_blob = DataBlob {
            cb_data,
            pb_data: plaintext.as_ptr() as *mut u8,
        };
        let mut out_blob = DataBlob {
            cb_data: 0,
            pb_data: ptr::null_mut(),
        };

        // SAFETY: `in_blob` points to valid memory for the duration of the call;
        // `out_blob` is a valid out-parameter filled by Win32 DPAPI.
        let ok = unsafe {
            CryptProtectData(
                &in_blob,
                ptr::null(),
                ptr::null(),
                ptr::null_mut(),
                ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        };
        let guard = LocalMemGuard {
            ptr: out_blob.pb_data,
            len: out_blob.cb_data as usize,
            zeroize_on_drop: false,
        };
        if ok == 0 || guard.ptr.is_null() || guard.len == 0 {
            return None;
        }

        // SAFETY: `guard.ptr` is non-null and valid for `guard.len` bytes until `guard` drops.
        let cipher = unsafe { std::slice::from_raw_parts(guard.ptr, guard.len) };
        let encoded = STANDARD.encode(cipher);
        Some(format!("{DPAPI_PREFIX}{encoded}"))
    }

    pub(super) fn unprotect(b64_payload: &str) -> Option<String> {
        let cipher = STANDARD.decode(b64_payload.trim()).ok()?;
        if cipher.is_empty() {
            return None;
        }
        let cb_data = u32::try_from(cipher.len()).ok()?;
        let in_blob = DataBlob {
            cb_data,
            pb_data: cipher.as_ptr() as *mut u8,
        };
        let mut out_blob = DataBlob {
            cb_data: 0,
            pb_data: ptr::null_mut(),
        };

        // SAFETY: `in_blob` points to valid ciphertext bytes; `ppsz_data_descr` is NULL so no
        // description string is allocated; `out_blob` is freed & zeroized by `LocalMemGuard`.
        let ok = unsafe {
            CryptUnprotectData(
                &in_blob,
                ptr::null_mut(),
                ptr::null(),
                ptr::null_mut(),
                ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        };
        let guard = LocalMemGuard {
            ptr: out_blob.pb_data,
            len: out_blob.cb_data as usize,
            zeroize_on_drop: true,
        };
        if ok == 0 || guard.ptr.is_null() || guard.len == 0 {
            return None;
        }

        // SAFETY: `guard.ptr` is non-null and valid for `guard.len` bytes until `guard` drops.
        let plain_bytes = unsafe { std::slice::from_raw_parts(guard.ptr, guard.len) };
        let owned = plain_bytes.to_vec();
        match String::from_utf8(owned) {
            Ok(s) => Some(s),
            Err(e) => {
                let mut invalid = e.into_bytes();
                zeroize_bytes(&mut invalid);
                None
            }
        }
    }
}

/// Manages the local ALS API key strictly outside the git repository
/// (stored encrypted at rest with Windows DPAPI in OS app data dir or read from environment variable).
/// Raw keys are NEVER serialized back to the frontend or written to logs.
pub struct ApiKeyStore {
    key_path: PathBuf,
    cached: Mutex<Option<String>>,
}

impl fmt::Debug for ApiKeyStore {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let configured = self.is_configured();
        f.debug_struct("ApiKeyStore")
            .field("configured", &configured)
            .finish()
    }
}

impl Drop for ApiKeyStore {
    fn drop(&mut self) {
        if let Some(old) = self
            .cached
            .get_mut()
            .unwrap_or_else(|e| e.into_inner())
            .take()
        {
            zeroize_string(old);
        }
    }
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

    fn is_configured(&self) -> bool {
        if lock_unpoisoned(&self.cached)
            .as_deref()
            .is_some_and(is_valid_api_key)
        {
            return true;
        }
        if let Ok(env_val) = std::env::var(ENV_KEY_NAME) {
            let valid = is_valid_trimmed_key(&env_val);
            zeroize_string(env_val);
            return valid;
        }
        false
    }

    fn get_key_with_env(&self, env_val: Option<&str>) -> Option<String> {
        {
            let guard = lock_unpoisoned(&self.cached);
            if let Some(k) = guard.as_deref().filter(|k| is_valid_api_key(k)) {
                return Some(k.to_string());
            }
        }
        env_val.and_then(clean_and_validate_key)
    }

    pub fn get_key(&self) -> Option<String> {
        let env_val = std::env::var(ENV_KEY_NAME).ok();
        let res = self.get_key_with_env(env_val.as_deref());
        if let Some(raw_env) = env_val {
            zeroize_string(raw_env);
        }
        res
    }

    fn status_from_cached_and_env(cached: &Option<String>, env_val: Option<&str>) -> ApiKeyStatus {
        if let Some(k) = cached.as_deref().filter(|k| is_valid_api_key(k)) {
            return ApiKeyStatus {
                configured: true,
                masked_hint: Some(mask_key(k)),
                source: "local_appdata".into(),
            };
        }
        if let Some(valid_env) = env_val.and_then(clean_and_validate_key) {
            let masked = mask_key(&valid_env);
            zeroize_string(valid_env);
            return ApiKeyStatus {
                configured: true,
                masked_hint: Some(masked),
                source: "environment".into(),
            };
        }
        ApiKeyStatus {
            configured: false,
            masked_hint: None,
            source: "none".into(),
        }
    }

    pub fn status(&self) -> ApiKeyStatus {
        let guard = lock_unpoisoned(&self.cached);
        let env_val = std::env::var(ENV_KEY_NAME).ok();
        let status = Self::status_from_cached_and_env(&guard, env_val.as_deref());
        if let Some(raw_env) = env_val {
            zeroize_string(raw_env);
        }
        status
    }

    pub fn save_key(&self, raw_key: &str) -> Result<ApiKeyStatus, AppError> {
        let trimmed = raw_key.trim_start_matches('\u{feff}').trim();
        if !is_valid_api_key(trimmed) {
            return Err(AppError::invalid_input(
                "API Key 格式无效（需为 12–128 位字母/数字）。",
            ));
        }

        let payload = encode_key_for_disk(trimmed)?;

        let mut guard = lock_unpoisoned(&self.cached);
        if !self.key_path.as_os_str().is_empty() {
            if let Some(parent) = self.key_path.parent() {
                if !parent.as_os_str().is_empty() && std::fs::create_dir_all(parent).is_err() {
                    zeroize_string(payload);
                    return Err(AppError::new(
                        ErrorCode::StorageError,
                        "无法创建本地密钥保存目录。",
                    ));
                }
            }
            if let Err(err) = atomic_write_key_file(&self.key_path, payload.as_bytes()) {
                zeroize_string(payload);
                return Err(err);
            }
        }
        zeroize_string(payload);

        if let Some(old) = guard.replace(trimmed.to_string()) {
            zeroize_string(old);
        }
        Ok(Self::status_from_cached_and_env(&guard, None))
    }

    pub fn clear_key(&self) -> Result<ApiKeyStatus, AppError> {
        let mut guard = lock_unpoisoned(&self.cached);
        if !self.key_path.as_os_str().is_empty() {
            match std::fs::remove_file(&self.key_path) {
                Ok(()) => {}
                Err(e) if e.kind() == ErrorKind::NotFound => {}
                Err(_) => {
                    return Err(AppError::new(
                        ErrorCode::StorageError,
                        "移除本地 API Key 文件失败。",
                    ));
                }
            }
        }
        if let Some(old) = guard.take() {
            zeroize_string(old);
        }
        let env_val = std::env::var(ENV_KEY_NAME).ok();
        let status = Self::status_from_cached_and_env(&guard, env_val.as_deref());
        if let Some(raw_env) = env_val {
            zeroize_string(raw_env);
        }
        Ok(status)
    }
}

fn encode_key_for_disk(trimmed: &str) -> Result<String, AppError> {
    #[cfg(windows)]
    {
        dpapi::protect(trimmed.as_bytes())
            .ok_or_else(|| AppError::new(ErrorCode::StorageError, "本地加密保存 API Key 失败。"))
    }
    #[cfg(not(windows))]
    {
        Ok(trimmed.to_string())
    }
}

fn atomic_write_key_file(path: &Path, data: &[u8]) -> Result<(), AppError> {
    let storage_err = || AppError::new(ErrorCode::StorageError, "写入本地 API Key 文件失败。");
    let tmp_name = format!(
        "{}.tmp.{}",
        path.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(KEY_FILENAME),
        std::process::id()
    );
    let tmp_path = path.with_file_name(tmp_name);

    {
        let mut opts = OpenOptions::new();
        opts.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut file = opts.open(&tmp_path).map_err(|_| storage_err())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&tmp_path, std::fs::Permissions::from_mode(0o600));
        }
        if file.write_all(data).is_err() || file.sync_all().is_err() {
            drop(file);
            let _ = std::fs::remove_file(&tmp_path);
            return Err(storage_err());
        }
    }

    if std::fs::rename(&tmp_path, path).is_ok() {
        return Ok(());
    }

    // Fallback when rename cannot replace an existing destination (e.g., Windows file lock edge cases).
    #[cfg(windows)]
    {
        if path.exists() {
            let _ = std::fs::remove_file(path);
            if std::fs::rename(&tmp_path, path).is_ok() {
                return Ok(());
            }
        }
        let direct_ok = std::fs::write(path, data).is_ok();
        let _ = std::fs::remove_file(&tmp_path);
        if direct_ok {
            return Ok(());
        }
    }

    let _ = std::fs::remove_file(&tmp_path);
    Err(storage_err())
}

fn load_key_from_disk(path: &Path) -> Option<String> {
    if path.as_os_str().is_empty() || !path.exists() {
        return None;
    }
    let raw = std::fs::read_to_string(path).ok()?;
    let result = {
        let trimmed = raw.trim_start_matches('\u{feff}').trim();
        if let Some(b64) = trimmed.strip_prefix(DPAPI_PREFIX) {
            #[cfg(windows)]
            {
                dpapi::unprotect(b64).and_then(|decrypted| {
                    let valid = clean_and_validate_key(&decrypted);
                    zeroize_string(decrypted);
                    valid
                })
            }
            #[cfg(not(windows))]
            {
                let _ = b64;
                None
            }
        } else {
            // Transparent legacy plaintext key fallback for seamless upgrades.
            clean_and_validate_key(trimmed)
        }
    };
    zeroize_string(raw);
    result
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

    #[cfg(windows)]
    #[test]
    fn dpapi_encrypts_at_rest_and_round_trips() {
        let dir = tempdir().unwrap();
        let secret = "apex_dpapi_key_9876543210abcd";
        let store = ApiKeyStore::new(dir.path().to_path_buf());
        store.save_key(secret).unwrap();

        let raw_on_disk = std::fs::read_to_string(dir.path().join(KEY_FILENAME)).unwrap();
        assert!(raw_on_disk.starts_with(DPAPI_PREFIX));
        assert!(!raw_on_disk.contains(secret));

        let reloaded = ApiKeyStore::new(dir.path().to_path_buf());
        assert_eq!(reloaded.get_key().as_deref(), Some(secret));
        assert!(dpapi::unprotect("not-valid-base64!!!").is_none());
    }

    #[test]
    fn legacy_plaintext_reads_and_invalid_disk_key_is_rejected() {
        let dir = tempdir().unwrap();
        let path = dir.path().join(KEY_FILENAME);

        // Legacy plaintext key still loads transparently
        let legacy = "legacy_plain_key_12345678";
        std::fs::write(&path, legacy).unwrap();
        assert_eq!(load_key_from_disk(&path).as_deref(), Some(legacy));

        // Invalid syntax on disk is rejected
        std::fs::write(&path, "invalid key with spaces!").unwrap();
        assert_eq!(load_key_from_disk(&path), None);

        std::fs::write(&path, "tooshort").unwrap();
        assert_eq!(load_key_from_disk(&path), None);
    }

    #[test]
    fn enforces_api_key_validation_for_env_and_cache() {
        let store = ApiKeyStore::in_memory_empty();
        assert_eq!(store.get_key_with_env(Some("short")), None);
        assert_eq!(
            store.get_key_with_env(Some("bad key with spaces 12345")),
            None
        );
        assert_eq!(store.get_key_with_env(Some(&"a".repeat(129))), None);

        let valid_env = "apex_env_key_1234567890wxyz";
        assert_eq!(
            store.get_key_with_env(Some(&format!("  \u{feff}{valid_env}\n"))),
            Some(valid_env.to_string())
        );

        let st_invalid = ApiKeyStore::status_from_cached_and_env(&None, Some("bad$key_12345678"));
        assert!(!st_invalid.configured);
        assert_eq!(st_invalid.source, "none");

        let st_valid = ApiKeyStore::status_from_cached_and_env(&None, Some(valid_env));
        assert!(st_valid.configured);
        assert_eq!(st_valid.source, "environment");
        assert_eq!(st_valid.masked_hint.as_deref(), Some("••••••••wxyz"));
    }

    #[test]
    fn atomic_save_overwrite_clear_and_redacted_debug() {
        let dir = tempdir().unwrap();
        let store = ApiKeyStore::new(dir.path().to_path_buf());
        let first = "apex_first_key_111122223333";
        let second = "apex_second_key_444455556666";

        store.save_key(first).unwrap();
        store.save_key(second).unwrap();

        // No stray temp files remain
        let entries: Vec<String> = std::fs::read_dir(dir.path())
            .unwrap()
            .filter_map(|e| e.ok())
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(entries, vec![KEY_FILENAME.to_string()]);

        let reloaded = ApiKeyStore::new(dir.path().to_path_buf());
        assert_eq!(reloaded.get_key().as_deref(), Some(second));

        let dbg = format!("{reloaded:?}");
        assert_eq!(dbg, "ApiKeyStore { configured: true }");
        assert!(!dbg.contains(second));
        assert!(!dbg.contains(KEY_FILENAME));

        reloaded.clear_key().unwrap();
        // Second clear is idempotent
        reloaded.clear_key().unwrap();
        assert!(!dir.path().join(KEY_FILENAME).exists());
        assert_eq!(format!("{reloaded:?}"), "ApiKeyStore { configured: false }");
    }
}
