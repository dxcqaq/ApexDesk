pub mod als;
pub mod als_api;
pub mod fixture;
pub mod import;
pub mod leaderboard;
pub mod maps;

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::{DateTime, Utc};
use reqwest::header::RETRY_AFTER;
use reqwest::redirect::Policy;
use tokio::sync::{Mutex, Semaphore};
use url::Url;

use crate::error::{AppError, ErrorCode};

pub const REQUEST_TIMEOUT_SECS: u64 = 12;
pub const MAX_RESPONSE_BYTES: usize = 5 * 1024 * 1024;
pub const CACHE_TTL_SECS: u64 = 180;
const MAX_REDIRECT_HOPS: usize = 5;
const ALLOWED_FETCH_HOSTS: &[&str] = &[
    "api.mozambiquehe.re",
    "apexlegendsstatus.com",
    "apexranked.com",
];
const AUTH_HEADER_ALLOWED_HOST: &str = "api.mozambiquehe.re";
const APEXRANKED_HOST: &str = "apexranked.com";
const USER_AGENT: &str = concat!(
    "ApexDesk/",
    env!("CARGO_PKG_VERSION"),
    " (+https://github.com/dxcqaq/ApexDesk)"
);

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
        let client = reqwest::Client::builder()
            .use_rustls_tls()
            .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
            .connect_timeout(Duration::from_secs(8))
            .redirect(redirect_policy)
            .user_agent(USER_AGENT)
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

    pub fn validate_fetch_url(raw_url: &str) -> Result<(Url, String), AppError> {
        let parsed =
            Url::parse(raw_url).map_err(|_| AppError::invalid_input("请求地址格式无效。"))?;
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
        Ok((parsed, host))
    }

    pub async fn cooldown_info(&self, host: &str) -> Option<(DateTime<Utc>, ErrorCode, String)> {
        let mut guard = self.state.lock().await;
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
        let mut guard = self.state.lock().await;
        guard.cooldown_until.insert(
            host.to_string(),
            (until_inst, until_utc, code, reason.into()),
        );
    }

    pub async fn fetch_with_guard(
        &self,
        raw_url: &str,
        auth_header: Option<&str>,
    ) -> Result<HttpResponse, AppError> {
        let (url, host) = Self::validate_fetch_url(raw_url)?;

        let sem = {
            let mut guard = self.state.lock().await;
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

        let _permit = sem
            .acquire_owned()
            .await
            .map_err(|_| AppError::new(ErrorCode::Offline, "请求队列不可用。"))?;

        // Respect standard ALS API (~2 req/s) rate limit politely when multiple dashboard calls run
        if host == AUTH_HEADER_ALLOWED_HOST {
            let wait_dur = {
                let guard = self.state.lock().await;
                guard.last_hit.get(&host).and_then(|prev| {
                    let min_gap = Duration::from_millis(550);
                    min_gap.checked_sub(prev.elapsed())
                })
            };
            if let Some(d) = wait_dur {
                tokio::time::sleep(d).await;
            }
            let mut guard = self.state.lock().await;
            guard.last_hit.insert(host.clone(), Instant::now());
        }

        let mut req_builder = self
            .client
            .get(url.as_str())
            .header(
                "Accept",
                "application/json,text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
            )
            .header("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8");

        // Strictly send Authorization header ONLY to api.mozambiquehe.re — never leak to other hosts!
        if host == AUTH_HEADER_ALLOWED_HOST {
            if let Some(key) = auth_header {
                let clean = key.trim_start_matches('\u{feff}').trim();
                if !clean.is_empty() {
                    req_builder = req_builder.header("Authorization", clean);
                }
            }
        }

        let mut resp = req_builder.send().await.map_err(map_reqwest_error)?;

        let status = resp.status().as_u16();
        let final_url = resp.url().to_string();
        Self::validate_fetch_url(&final_url)?;

        let retry_after_s = resp
            .headers()
            .get(RETRY_AFTER)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.trim().parse::<u64>().ok());

        if let Some(cl) = resp.content_length() {
            if cl > MAX_RESPONSE_BYTES as u64 {
                return Err(AppError::new(
                    ErrorCode::SourceChanged,
                    "来源响应体超过 5 MiB 限制，已中止读取。",
                ));
            }
        }

        let initial_cap = resp
            .content_length()
            .map(|cl| (cl as usize).min(MAX_RESPONSE_BYTES))
            .unwrap_or(0);
        let mut buf: Vec<u8> = Vec::with_capacity(initial_cap);
        while let Some(chunk) = resp.chunk().await.map_err(map_reqwest_error)? {
            if chunk.len() > MAX_RESPONSE_BYTES - buf.len() {
                return Err(AppError::new(
                    ErrorCode::SourceChanged,
                    "来源响应体超过 5 MiB 限制，已中止读取。",
                ));
            }
            buf.extend_from_slice(&chunk);
        }

        let body = String::from_utf8_lossy(&buf).into_owned();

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

        Ok(HttpResponse {
            status,
            final_url,
            body,
            retry_after_s,
        })
    }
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

pub fn is_verification_interstitial(body: &str) -> bool {
    is_verification_interstitial_lower(&body.to_ascii_lowercase())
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
}
