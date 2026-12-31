use crate::domain::{ProviderHealth, ProviderHealthState, SourceId};
use crate::error::{AppError, ErrorCode};
use crate::providers::is_verification_interstitial;

/// Per M0 empirical testing (docs/provider-matrix.md), VeryApex public player pages
/// (`https://www.veryapex.com/player/PC/{uid}`) currently serve a 24 KB Next.js client shell
/// with no SSR player profile, rank, or per-match cards.
/// This module strictly classifies responses without fabricating matches from RP sample points
/// or calling undocumented private APIs.
pub fn classify_veryapex_html(html: &str) -> Result<(), AppError> {
    if is_verification_interstitial(html) {
        return Err(AppError::new(
            ErrorCode::VerificationRequired,
            "VeryApex 返回安全验证页，已停止读取，请直接打开原站核对。",
        ));
    }
    if html.contains("initialExpectedRp") || html.contains("__next_f") {
        return Err(AppError::new(
            ErrorCode::SourceChanged,
            "VeryApex 页面为客户端脚本渲染壳，当前免密钥程序直读不提供档案或逐局数据，请点击外部链接在浏览器核对 UID。",
        ));
    }
    Err(AppError::new(
        ErrorCode::SourceChanged,
        "VeryApex 页面未包含可验证的静态档案字段。",
    ))
}

pub fn veryapex_health() -> ProviderHealth {
    ProviderHealth {
        source: SourceId::VeryApex,
        label: "VeryApex".into(),
        capability: "仅受控外链（跨站核对 UID）".into(),
        state: ProviderHealthState::Unavailable,
        detail:
            "M0 实测确认公开页面为 Next.js 客户端渲染壳且仅含 RP 采样点，不提供程序直读与逐局伤害。"
                .into(),
        cooldown_until_utc: None,
    }
}
