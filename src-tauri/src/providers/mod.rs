pub mod als;
pub mod als_api;
pub mod fixture;
pub mod import;
pub mod leaderboard;
pub mod maps;

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use chrono::{DateTime, Utc};
use reqwest::header::{
    HeaderMap, HeaderValue, ACCEPT, ACCEPT_LANGUAGE, AUTHORIZATION, RETRY_AFTER,
};
use reqwest::redirect::Policy;
use tokio::sync::Semaphore;
use url::Url;

use crate::error::{AppError, ErrorCode};

pub const REQUEST_TIMEOUT_SECS: u64 = 12;
pub const MAX_RESPONSE_BYTES: usize = 5 * 1024 * 1024;
pub const CACHE_TTL_SECS: u64 = 180;
const MAX_INITIAL_CAPACITY: usize = 256 * 1024;
const MAX_INTERSTITIAL_SCAN_BYTES: usize = 64 * 1024;
const MAX_REDIRECT_HOPS: usize = 5;
const MAX_TRANSIENT_RETRIES: usize = 2;
const RETRY_BACKOFF_MS: [u64; MAX_TRANSIENT_RETRIES] = [250, 650];
const ALLOWED_FETCH_HOSTS: &[&str] = &[
    "api.mozambiquehe.re",
    "apexlegendsstatus.com",
    "apexranked.com",
];
const ALLOWED_MEDIA_HOSTS: &[&str] = &[
    "api.mozambiquehe.re",
    "apexlegendsstatus.com",
    "apexranked.com",
    "secure.download.dm.origin.com",
    "drop-assets.ea.com",
];
const AUTH_HEADER_ALLOWED_HOST: &str = "api.mozambiquehe.re";
const APEXRANKED_HOST: &str = "apexranked.com";
const USER_AGENT: &str = concat!(
    "ApexDesk/",
    env!("CARGO_PKG_VERSION"),
    " (+https://github.com/dxcqaq/ApexDesk)"
);

fn lock_unpoisoned<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

#[derive(Debug, Clone)]
pub struct HttpResponse {
    pub status: u16,
    pub final_url: String,
    pub body: String,
    pub retry_after_s: Option<u64>,
}

pub type BoxFuture<'a, T> = std::pin::Pin<Box<dyn std::future::Future<Output = T> + Send + 'a>>;

pub trait HttpTransport: Send + Sync {
    fn get<'a>(&'a self, url: &'a str) -> BoxFuture<'a, Result<HttpResponse, AppError>> {
        self.get_with_auth(url, None)
    }

    fn get_with_auth<'a>(
        &'a self,
        url: &'a str,
        auth_header: Option<&'a str>,
    ) -> BoxFuture<'a, Result<HttpResponse, AppError>>;
}

#[derive(Default)]
pub struct HostGuardState {
    pub semaphores: HashMap<String, Arc<Semaphore>>,
    pub cooldown_until: HashMap<String, (Instant, DateTime<Utc>, ErrorCode, String)>,
    pub last_hit: HashMap<String, Instant>,
}

pub struct SafeHttpClient {
    client: reqwest::Client,
    state: Mutex<HostGuardState>,
}

impl SafeHttpClient {
    pub fn new() -> Result<Self, AppError> {
        let redirect_policy = Policy::custom(|attempt| {
            match Self::validate_redirect_hop(attempt.previous().len(), attempt.url()) {
                Ok(()) => attempt.follow(),
                Err(reason) => attempt.error(reason),
            }
        });
        let mut default_headers = HeaderMap::new();
        default_headers.insert(
            ACCEPT,
            HeaderValue::from_static(
                "application/json,text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
            ),
        );
        default_headers.insert(
            ACCEPT_LANGUAGE,
            HeaderValue::from_static("en-US,en;q=0.9,zh-CN;q=0.8"),
        );
        let client = reqwest::Client::builder()
            .use_rustls_tls()
            .https_only(true)
            .min_tls_version(reqwest::tls::Version::TLS_1_2)
            .tcp_nodelay(true)
            .tcp_keepalive(Duration::from_secs(30))
            .pool_idle_timeout(Duration::from_secs(60))
            .pool_max_idle_per_host(4)
            .http2_keep_alive_interval(Duration::from_secs(20))
            .http2_keep_alive_while_idle(true)
            .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
            .connect_timeout(Duration::from_secs(8))
            .redirect(redirect_policy)
            .user_agent(USER_AGENT)
            .default_headers(default_headers)
            .build()
            .map_err(|_| AppError::new(ErrorCode::Offline, "初始化网络客户端失败。"))?;
        Ok(Self {
            client,
            state: Mutex::new(HostGuardState::default()),
        })
    }

    pub fn validate_redirect_hop(previous_hops: usize, next_url: &Url) -> Result<(), &'static str> {
        if previous_hops > MAX_REDIRECT_HOPS {
            return Err("too many redirects");
        }
        if next_url.scheme() != "https" {
            return Err("redirect scheme must be https");
        }
        let Some(host) = next_url.host_str() else {
            return Err("redirect missing host");
        };
        let lower_host = host.to_ascii_lowercase();
        if !ALLOWED_FETCH_HOSTS.contains(&lower_host.as_str()) {
            return Err("redirect target host not in allowlist");
        }
        Ok(())
    }

    fn host_concurrency_limit(host: &str) -> usize {
        if host == APEXRANKED_HOST {
            3
        } else {
            1
        }
    }

    fn validate_parsed_url(parsed: &reqwest::Url) -> Result<String, AppError> {
        if parsed.scheme() != "https" {
            return Err(AppError::invalid_input("仅允许 HTTPS 公开请求。"));
        }
        let host = parsed
            .host_str()
            .ok_or_else(|| AppError::invalid_input("缺少目标主机名。"))?
            .to_ascii_lowercase();
        if !ALLOWED_FETCH_HOSTS.contains(&host.as_str()) {
            return Err(AppError::invalid_input("目标主机不在允许的白名单范围内。"));
        }
        Ok(host)
    }

    pub fn validate_fetch_url(raw_url: &str) -> Result<(Url, String), AppError> {
        let parsed =
            Url::parse(raw_url).map_err(|_| AppError::invalid_input("请求地址格式无效。"))?;
        let host = Self::validate_parsed_url(&parsed)?;
        Ok((parsed, host))
    }

    pub async fn cooldown_info(&self, host: &str) -> Option<(DateTime<Utc>, ErrorCode, String)> {
        let mut guard = lock_unpoisoned(&self.state);
        if let Some((until_inst, until_utc, code, msg)) = guard.cooldown_until.get(host).cloned() {
            if Instant::now() < until_inst {
                return Some((until_utc, code, msg));
            }
            guard.cooldown_until.remove(host);
        }
        None
    }

    pub async fn set_cooldown(
        &self,
        host: &str,
        secs: u64,
        code: ErrorCode,
        reason: impl Into<String>,
    ) {
        let clamped = secs.clamp(5, 1800);
        let until_inst = Instant::now() + Duration::from_secs(clamped);
        let until_utc = Utc::now() + chrono::Duration::seconds(clamped as i64);
        let mut guard = lock_unpoisoned(&self.state);
        guard.cooldown_until.insert(
            host.to_string(),
            (until_inst, until_utc, code, reason.into()),
        );
    }

    async fn enforce_host_rate_gap(&self, host: &str) {
        // Respect standard ALS API (~2 req/s) rate limit politely when multiple dashboard calls run
        if host == AUTH_HEADER_ALLOWED_HOST {
            let wait_dur = {
                let guard = lock_unpoisoned(&self.state);
                guard.last_hit.get(host).and_then(|prev| {
                    let min_gap = Duration::from_millis(550);
                    min_gap.checked_sub(prev.elapsed())
                })
            };
            if let Some(d) = wait_dur {
                tokio::time::sleep(d).await;
            }
            let mut guard = lock_unpoisoned(&self.state);
            guard.last_hit.insert(host.to_string(), Instant::now());
        }
    }

    pub async fn fetch_with_guard(
        &self,
        raw_url: &str,
        auth_header: Option<&str>,
    ) -> Result<HttpResponse, AppError> {
        let (url, host) = Self::validate_fetch_url(raw_url)?;

        let sem = {
            let mut guard = lock_unpoisoned(&self.state);
            if let Some((until_inst, _, code, msg)) = guard.cooldown_until.get(&host).cloned() {
                let now = Instant::now();
                if now < until_inst {
                    let rem = (until_inst - now).as_secs().max(1);
                    let mut err = AppError::new(code, msg);
                    err.retry_after_s = Some(rem);
                    return Err(err);
                }
                guard.cooldown_until.remove(&host);
            }
            let limit = Self::host_concurrency_limit(&host);
            guard
                .semaphores
                .entry(host.clone())
                .or_insert_with(|| Arc::new(Semaphore::new(limit)))
                .clone()
        };

        // Strictly send Authorization header ONLY to api.mozambiquehe.re — never leak to other hosts!
        let auth_header_val = match (host == AUTH_HEADER_ALLOWED_HOST, auth_header) {
            (true, Some(key)) => {
                let clean = key.trim_start_matches('\u{feff}').trim();
                if !clean.is_empty() {
                    let mut val = HeaderValue::from_str(clean).map_err(|_| {
                        AppError::invalid_input("API Key 包含非法请求头字符，请重新配置。")
                    })?;
                    val.set_sensitive(true);
                    Some(val)
                } else {
                    None
                }
            }
            _ => None,
        };

        let _permit = sem
            .acquire_owned()
            .await
            .map_err(|_| AppError::new(ErrorCode::Offline, "请求队列不可用。"))?;

        let mut attempt = 0usize;
        loop {
            self.enforce_host_rate_gap(&host).await;

            let mut req_builder = self.client.get(url.as_str());
            if let Some(ref val) = auth_header_val {
                req_builder = req_builder.header(AUTHORIZATION, val.clone());
            }

            let mut resp = match req_builder.send().await {
                Ok(r) => r,
                Err(err) => {
                    if attempt < MAX_TRANSIENT_RETRIES && is_retryable_reqwest_error(&err) {
                        tokio::time::sleep(transient_retry_delay(attempt)).await;
                        attempt += 1;
                        continue;
                    }
                    return Err(map_reqwest_error(err));
                }
            };

            Self::validate_parsed_url(resp.url())?;
            let status = resp.status().as_u16();
            if attempt < MAX_TRANSIENT_RETRIES && is_retryable_status(status) {
                drop(resp);
                tokio::time::sleep(transient_retry_delay(attempt)).await;
                attempt += 1;
                continue;
            }

            let final_url = resp.url().to_string();

            let retry_after_s = resp
                .headers()
                .get(RETRY_AFTER)
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.trim().parse::<u64>().ok());

            if resp
                .content_length()
                .is_some_and(|cl| cl > MAX_RESPONSE_BYTES as u64)
            {
                return Err(AppError::new(
                    ErrorCode::SourceChanged,
                    "来源响应体超过 5 MiB 限制，已中止读取。",
                ));
            }

            let initial_cap = resp
                .content_length()
                .map(|cl| {
                    usize::try_from(cl)
                        .unwrap_or(MAX_INITIAL_CAPACITY)
                        .min(MAX_INITIAL_CAPACITY)
                })
                .unwrap_or(0);
            let mut buf: Vec<u8> = Vec::with_capacity(initial_cap);
            let mut chunk_retry = false;
            loop {
                match resp.chunk().await {
                    Ok(Some(chunk)) => {
                        if chunk.len() > MAX_RESPONSE_BYTES - buf.len() {
                            return Err(AppError::new(
                                ErrorCode::SourceChanged,
                                "来源响应体超过 5 MiB 限制，已中止读取。",
                            ));
                        }
                        buf.extend_from_slice(&chunk);
                    }
                    Ok(None) => break,
                    Err(err) => {
                        if attempt < MAX_TRANSIENT_RETRIES && is_retryable_reqwest_error(&err) {
                            chunk_retry = true;
                            break;
                        }
                        return Err(map_reqwest_error(err));
                    }
                }
            }
            if chunk_retry {
                drop(resp);
                tokio::time::sleep(transient_retry_delay(attempt)).await;
                attempt += 1;
                continue;
            }

            let body = match String::from_utf8(buf) {
                Ok(s) => s,
                Err(e) => String::from_utf8_lossy(e.as_bytes()).into_owned(),
            };

            if status == 429 {
                let wait = retry_after_s.unwrap_or(15);
                self.set_cooldown(
                    &host,
                    wait,
                    ErrorCode::RateLimited,
                    format!("来源触发限流（HTTP 429），请在 {wait} 秒后重试。"),
                )
                .await;
            } else if (status == 401 || status == 403) && host != AUTH_HEADER_ALLOWED_HOST {
                self.set_cooldown(
                    &host,
                    180,
                    ErrorCode::VerificationRequired,
                    format!("来源返回访问受限（HTTP {status}），已暂停该来源查询。"),
                )
                .await;
            }

            return Ok(HttpResponse {
                status,
                final_url,
                body,
                retry_after_s,
            });
        }
    }
}

fn is_retryable_status(status: u16) -> bool {
    matches!(status, 502..=504)
}

fn is_retryable_reqwest_error(err: &reqwest::Error) -> bool {
    if err.is_redirect() || err.is_timeout() {
        return false;
    }
    err.is_connect() || err.is_body()
}

fn transient_retry_delay(retry_idx: usize) -> Duration {
    let base_ms = RETRY_BACKOFF_MS.get(retry_idx).copied().unwrap_or(650);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.subsec_nanos())
        .unwrap_or(0);
    let jitter_ms = u64::from(nanos % 100);
    Duration::from_millis(base_ms + jitter_ms)
}

impl HttpTransport for SafeHttpClient {
    fn get_with_auth<'a>(
        &'a self,
        url: &'a str,
        auth_header: Option<&'a str>,
    ) -> BoxFuture<'a, Result<HttpResponse, AppError>> {
        Box::pin(async move { self.fetch_with_guard(url, auth_header).await })
    }
}

fn map_reqwest_error(err: reqwest::Error) -> AppError {
    if err.is_redirect() {
        AppError::invalid_input("来源重定向次数超限或跳转地址不在允许的白名单范围内。")
    } else if err.is_timeout() {
        AppError::new(
            ErrorCode::Timeout,
            "请求来源超时（超过 12 秒），请检查网络或代理后重试。",
        )
    } else if err.is_connect() {
        AppError::new(
            ErrorCode::Offline,
            "网络连接失败，当前可能处于离线状态或无法访问目标服务。",
        )
    } else {
        AppError::new(ErrorCode::Offline, "无法从在线服务读取数据，请稍后重试。")
    }
}

/// Zero-allocation ASCII case-insensitive substring search.
/// `needle_lower` must already be ASCII lowercase.
pub(crate) fn contains_ascii_icase(haystack: &str, needle_lower: &str) -> bool {
    let needle = needle_lower.as_bytes();
    if needle.is_empty() {
        return true;
    }
    let hay = haystack.as_bytes();
    if hay.len() < needle.len() {
        return false;
    }
    let first = needle[0];
    let first_upper = first.to_ascii_uppercase();
    let last_start = hay.len() - needle.len();
    let mut i = 0;
    while i <= last_start {
        let b = hay[i];
        if (b == first || b == first_upper) && hay[i..i + needle.len()].eq_ignore_ascii_case(needle)
        {
            return true;
        }
        i += 1;
    }
    false
}

/// Validates external media URLs against the exact `img-src` CSP HTTPS allowlist.
#[allow(dead_code)]
pub(crate) fn is_allowed_media_url(url: &str) -> bool {
    let trimmed = url.trim();
    if !matches!(
        trimmed.as_bytes().get(..8),
        Some(prefix) if prefix.eq_ignore_ascii_case(b"https://")
    ) {
        return false;
    }
    let Ok(parsed) = Url::parse(trimmed) else {
        return false;
    };
    if parsed.scheme() != "https" || !parsed.username().is_empty() || parsed.password().is_some() {
        return false;
    }
    let Some(host) = parsed.host_str() else {
        return false;
    };
    let lower_host = host.to_ascii_lowercase();
    ALLOWED_MEDIA_HOSTS.contains(&lower_host.as_str())
}

pub fn is_verification_interstitial(body: &str) -> bool {
    let trimmed = body.trim_start_matches('\u{feff}').trim_start();
    if trimmed.starts_with('{') || trimmed.starts_with('[') {
        return false;
    }
    let mut end = body.len().min(MAX_INTERSTITIAL_SCAN_BYTES);
    while end > 0 && !body.is_char_boundary(end) {
        end -= 1;
    }
    let head = &body[..end];
    let has_interstitial_title = contains_ascii_icase(head, "<title>just a moment")
        || contains_ascii_icase(head, "attention required! | cloudflare")
        || contains_ascii_icase(head, "verify you are human")
        || contains_ascii_icase(head, "checking your browser before accessing");
    let has_challenge_form = contains_ascii_icase(head, "id=\"challenge-form\"")
        || contains_ascii_icase(head, "cf-turnstile")
        || contains_ascii_icase(head, "cf-browser-verification");
    has_interstitial_title || has_challenge_form
}

pub fn is_verification_interstitial_lower(lower: &str) -> bool {
    let has_interstitial_title = lower.contains("<title>just a moment")
        || lower.contains("attention required! | cloudflare")
        || lower.contains("verify you are human")
        || lower.contains("checking your browser before accessing");
    let has_challenge_form = lower.contains("id=\"challenge-form\"")
        || lower.contains("cf-turnstile")
        || lower.contains("cf-browser-verification");
    has_interstitial_title || has_challenge_form
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redirect_policy_enforces_hop_limit_https_and_host_allowlist() {
        let ok_url = Url::parse("https://apexranked.com/PredAce").unwrap();
        assert!(SafeHttpClient::validate_redirect_hop(1, &ok_url).is_ok());
        assert!(SafeHttpClient::validate_redirect_hop(5, &ok_url).is_ok());
        assert!(SafeHttpClient::validate_redirect_hop(6, &ok_url).is_err());

        let http_downgrade = Url::parse("http://apexranked.com/PredAce").unwrap();
        assert!(SafeHttpClient::validate_redirect_hop(1, &http_downgrade).is_err());

        for disallowed in [
            "https://169.254.169.254/latest/meta-data/",
            "https://127.0.0.1:8080/admin",
            "https://localhost/internal",
            "https://evil.example.com/steal",
            "https://apexranked.com.evil.com/fake",
        ] {
            let u = Url::parse(disallowed).unwrap();
            assert!(
                SafeHttpClient::validate_redirect_hop(1, &u).is_err(),
                "must reject redirect to {disallowed}"
            );
        }

        assert_eq!(SafeHttpClient::host_concurrency_limit("apexranked.com"), 3);
        assert_eq!(
            SafeHttpClient::host_concurrency_limit("api.mozambiquehe.re"),
            1
        );
        assert!(USER_AGENT.starts_with("ApexDesk/"));
    }

    #[test]
    fn allowed_media_url_matches_exact_csp_allowlist() {
        for allowed in [
            "https://api.mozambiquehe.re/assets/ranks/master.png",
            "https://apexlegendsstatus.com/assets/maps/Worlds_Edge.png",
            "https://apexranked.com/img/avatar.webp",
            "https://secure.download.dm.origin.com/production/avatar/prod/1/100x100.jpg",
            "https://DROP-ASSETS.EA.COM/images/banner.png",
        ] {
            assert!(
                is_allowed_media_url(allowed),
                "expected media URL to be allowed: {allowed}"
            );
        }

        for rejected in [
            "http://api.mozambiquehe.re/assets/ranks/master.png",
            "https://evil.example.com/track.png",
            "https://apexranked.com.evil.com/avatar.png",
            "https://user:pass@apexranked.com/avatar.png",
            "javascript:alert(1)",
            "data:image/png;base64,AAAA",
            "",
        ] {
            assert!(
                !is_allowed_media_url(rejected),
                "expected media URL to be rejected: {rejected}"
            );
        }
    }

    #[test]
    fn contains_ascii_icase_matches_without_allocations() {
        assert!(contains_ascii_icase(
            "Hello <TITLE>Just A Moment...</title>",
            "<title>just a moment"
        ));
        assert!(contains_ascii_icase(
            "前缀 CF-TURNSTILE 后缀",
            "cf-turnstile"
        ));
        assert!(contains_ascii_icase("abc", ""));
        assert!(!contains_ascii_icase("short", "longer-needle"));
        assert!(!contains_ascii_icase(
            "<html><body>ApexDesk OK</body></html>",
            "cf-turnstile"
        ));
    }

    #[test]
    fn interstitial_detection_skips_json_and_caps_scan_window() {
        // JSON payloads must short-circuit even if a player name/string contains marker text
        assert!(!is_verification_interstitial(
            r#"  {"player":"Verify you are human","tag":"cf-turnstile"}"#
        ));
        assert!(!is_verification_interstitial(
            r#"[{"note":"<title>Just a moment...</title>"}]"#
        ));

        // Real HTML interstitial markers within first 64 KiB are detected case-insensitively
        assert!(is_verification_interstitial(
            "<!DOCTYPE html><html><head><TITLE>Just A Moment...</TITLE></head></html>"
        ));
        assert!(is_verification_interstitial(
            "<div class=\"CF-Turnstile\" data-sitekey=\"demo\"></div>"
        ));

        // Marker strictly beyond 64 KiB boundary (with multi-byte UTF-8 padding) is not scanned
        let mut oversized = "中".repeat(22_000); // 66,000 bytes (> 65,536)
        oversized.push_str("<div id=\"challenge-form\"></div>");
        assert!(!is_verification_interstitial(&oversized));
    }

    #[test]
    fn tuned_http_client_builds_and_retry_policy_is_bounded() {
        assert!(SafeHttpClient::new().is_ok());

        for status in [502, 503, 504] {
            assert!(is_retryable_status(status));
        }
        for status in [200, 301, 400, 401, 403, 404, 429, 500, 501] {
            assert!(!is_retryable_status(status));
        }

        let d0 = transient_retry_delay(0);
        assert!(d0 >= Duration::from_millis(250) && d0 < Duration::from_millis(350));
        let d1 = transient_retry_delay(1);
        assert!(d1 >= Duration::from_millis(650) && d1 < Duration::from_millis(750));
    }
}
