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
    let has_long_hex_token = cleaned
        .split(|c: char| !c.is_ascii_alphanumeric())
        .any(|tok| tok.len() >= 24 && tok.chars().all(|c| c.is_ascii_hexdigit()));
    let has_sensitive_marker = has_long_hex_token
        || lower.contains("cookie:")
        || lower.contains("set-cookie")
        || lower.contains("authorization:")
        || lower.contains("auth=")
        || lower.contains("bearer ")
        || lower.contains("<html")
        || lower.contains("<!doctype")
        || lower.contains("c:\\users\\")
        || lower.contains("d:\\")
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_paths_cookies_html_and_hex_api_keys() {
        let msg = sanitize_error_message("failed reading C:\\Users\\alice\\AppData\\db.sqlite");
        assert!(!msg.contains("alice"));
        assert!(!msg.contains("C:\\Users"));

        let cookie_msg = sanitize_error_message("Cookie: session=secret123");
        assert!(!cookie_msg.contains("secret123"));

        let html_msg = sanitize_error_message("<!DOCTYPE html><html><body>403</body></html>");
        assert!(!html_msg.contains("<html"));

        let key_msg =
            sanitize_error_message("Request failed with key abcdef0123456789abcdef0123456789");
        assert!(!key_msg.contains("abcdef0123456789"));
    }
}
