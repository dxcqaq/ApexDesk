use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::domain::{PlayerCandidate, Snapshot};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    InvalidInput,
    NotFound,
    Ambiguous,
    Offline,
    Timeout,
    RateLimited,
    VerificationRequired,
    SourceChanged,
    StorageError,
    InvalidImport,
}

#[derive(Debug, Clone, Serialize, Deserialize, Error)]
#[error("{message}")]
pub struct AppError {
    pub code: ErrorCode,
    pub message: String,
    pub retry_after_s: Option<u64>,
    #[serde(default)]
    pub candidates: Vec<PlayerCandidate>,
    #[serde(default)]
    pub cached_fallback: Option<Box<Snapshot>>,
}

impl AppError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: sanitize_error_message(&message.into()),
            retry_after_s: None,
            candidates: Vec::new(),
            cached_fallback: None,
        }
    }

    pub fn invalid_input(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::InvalidInput, message)
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::NotFound, message)
    }

    pub fn ambiguous(message: impl Into<String>, candidates: Vec<PlayerCandidate>) -> Self {
        Self {
            code: ErrorCode::Ambiguous,
            message: sanitize_error_message(&message.into()),
            retry_after_s: None,
            candidates,
            cached_fallback: None,
        }
    }

    pub fn rate_limited(message: impl Into<String>, retry_after_s: Option<u64>) -> Self {
        Self {
            code: ErrorCode::RateLimited,
            message: sanitize_error_message(&message.into()),
            retry_after_s,
            candidates: Vec::new(),
            cached_fallback: None,
        }
    }

    pub fn with_cached_fallback(mut self, snapshot: Option<Snapshot>) -> Self {
        self.cached_fallback = snapshot.map(Box::new);
        self
    }
}

/// Ensures error summaries sent to the UI never expose raw HTML bodies,
/// credentials, API keys, cookies, or local host file system paths.
pub fn sanitize_error_message(raw: &str) -> String {
    let cleaned = raw.replace(['\r', '\n'], " ").trim().to_string();

    let lower = cleaned.to_lowercase();
    let has_sensitive_token = cleaned
        .split(|c: char| !(c.is_ascii_alphanumeric() || c == '-' || c == '_'))
        .any(|tok| {
            let is_hex_24 = tok.len() >= 24 && tok.chars().all(|c| c.is_ascii_hexdigit());
            let is_mixed_token_32 = tok.len() >= 32
                && tok.chars().any(|c| c.is_ascii_alphabetic())
                && tok.chars().any(|c| c.is_ascii_digit());
            is_hex_24 || is_mixed_token_32
        });
    let has_sensitive_marker = has_sensitive_token
        || contains_windows_drive_path(&cleaned)
        || contains_unc_path(&cleaned)
        || lower.contains("cookie:")
        || lower.contains("set-cookie")
        || lower.contains("authorization:")
        || lower.contains("x-api-key")
        || lower.contains("auth=")
        || lower.contains("api_key=")
        || lower.contains("apikey=")
        || lower.contains("token=")
        || lower.contains("bearer ")
        || lower.contains("<html")
        || lower.contains("<!doctype")
        || lower.contains("/users/")
        || lower.contains("/home/");

    if has_sensitive_marker {
        return "操作未完成（详细调试信息已脱敏，请检查输入、网络状态或 API Key 后重试）"
            .to_string();
    }

    if cleaned.chars().count() > 240 {
        let truncated: String = cleaned.chars().take(240).collect();
        format!("{truncated}…")
    } else {
        cleaned
    }
}

fn contains_windows_drive_path(s: &str) -> bool {
    let bytes = s.as_bytes();
    if bytes.len() < 3 {
        return false;
    }
    for i in 0..=bytes.len() - 3 {
        let boundary_ok = i == 0 || !bytes[i - 1].is_ascii_alphanumeric();
        if boundary_ok
            && bytes[i].is_ascii_alphabetic()
            && bytes[i + 1] == b':'
            && (bytes[i + 2] == b'\\' || bytes[i + 2] == b'/')
        {
            return true;
        }
    }
    false
}

fn contains_unc_path(s: &str) -> bool {
    let bytes = s.as_bytes();
    if bytes.len() < 3 {
        return false;
    }
    for i in 0..=bytes.len() - 3 {
        let boundary_ok = i == 0 || !bytes[i - 1].is_ascii_alphanumeric();
        if boundary_ok
            && bytes[i] == b'\\'
            && bytes[i + 1] == b'\\'
            && bytes[i + 2].is_ascii_alphanumeric()
        {
            return true;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_paths_cookies_html_and_hex_api_keys() {
        let msg = sanitize_error_message("failed reading C:\\Users\\alice\\AppData\\db.sqlite");
        assert!(!msg.contains("alice"));
        assert!(!msg.contains("C:\\Users"));

        let drive_e = sanitize_error_message("cannot open E:\\Private\\als-api.key");
        assert!(!drive_e.contains("Private"));
        assert!(!drive_e.contains("E:\\"));

        let cookie_msg = sanitize_error_message("Cookie: session=secret123");
        assert!(!cookie_msg.contains("secret123"));

        let html_msg = sanitize_error_message("<!DOCTYPE html><html><body>403</body></html>");
        assert!(!html_msg.contains("<html"));

        let key_msg =
            sanitize_error_message("Request failed with key abcdef0123456789abcdef0123456789");
        assert!(!key_msg.contains("abcdef0123456789"));

        let mixed_token_msg = sanitize_error_message(
            "Upstream rejected token apex_test_tok_Zx9Yq8Wp7Vo6Un5Tm4Sl3Rk2",
        );
        assert!(!mixed_token_msg.contains("apex_test_tok_"));

        let benign_url = sanitize_error_message("无法连接 https://apexranked.com 请稍后重试");
        assert!(benign_url.contains("https://apexranked.com"));

        let unc_msg = sanitize_error_message("cannot read \\\\corp-fs01\\private\\als-api.key");
        assert!(!unc_msg.contains("corp-fs01"));
        assert!(!unc_msg.contains("private"));

        let x_api_key_msg = sanitize_error_message("Header X-API-Key: apex_demo_key123 rejected");
        assert!(!x_api_key_msg.contains("apex_demo_key123"));

        let api_key_param =
            sanitize_error_message("GET https://api.mozambiquehe.re/bridge?api_key=apex_val_1");
        assert!(!api_key_param.contains("apex_val_1"));

        let apikey_param =
            sanitize_error_message("GET https://api.mozambiquehe.re/bridge?apikey=apex_val_2");
        assert!(!apikey_param.contains("apex_val_2"));

        let token_param = sanitize_error_message("upstream failed with token=apex_tok_short");
        assert!(!token_param.contains("apex_tok_short"));
    }
}
