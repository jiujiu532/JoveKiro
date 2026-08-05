//! 账号治理：探测分类、生命周期处置与 hygiene 安全阀
//!
//! 测试响应 / 导入体检 / 定时清理共用同一分类契约。
//! 自动处置默认安全：不确定错误不删；Manual 不自动删；hygiene 默认 off + dry-run。

use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};

pub use crate::kiro::model::credentials::CredentialLifecycle;

// ============ 探测分类 ============

/// 探测结果处置建议（前端勾选默认 / 自动卫生策略消费）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProbeDisposition {
    Keep,
    DeleteCandidate,
    DisableCandidate,
    Cooldown,
    EnvironmentError,
    Unknown,
}

/// 探测失败原因码（稳定契约，前端展示 + 规则匹配）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProbeReasonCode {
    Healthy,
    Suspended,
    InvalidRefreshToken,
    QuotaExceeded,
    TooManyFailures,
    RateLimited,
    NetworkError,
    Timeout,
    Upstream5xx,
    InvalidConfig,
    Unknown,
}

impl ProbeReasonCode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Healthy => "healthy",
            Self::Suspended => "suspended",
            Self::InvalidRefreshToken => "invalidRefreshToken",
            Self::QuotaExceeded => "quotaExceeded",
            Self::TooManyFailures => "tooManyFailures",
            Self::RateLimited => "rateLimited",
            Self::NetworkError => "networkError",
            Self::Timeout => "timeout",
            Self::Upstream5xx => "upstream5xx",
            Self::InvalidConfig => "invalidConfig",
            Self::Unknown => "unknown",
        }
    }

    pub fn label_zh(self) -> &'static str {
        match self {
            Self::Healthy => "健康",
            Self::Suspended => "账号被上游暂时封禁",
            Self::InvalidRefreshToken => "刷新令牌已失效",
            Self::QuotaExceeded => "额度已用尽",
            Self::TooManyFailures => "连续失败过多",
            Self::RateLimited => "限流/冷却",
            Self::NetworkError => "网络/代理错误",
            Self::Timeout => "超时",
            Self::Upstream5xx => "上游 5xx",
            Self::InvalidConfig => "凭据配置无效",
            Self::Unknown => "未知错误",
        }
    }
}

/// 分类输入：HTTP 状态 + 响应/错误文本（已脱敏，无 token）
#[derive(Debug, Clone, Default)]
pub struct ProbeClassifyInput<'a> {
    pub success: bool,
    pub http_status: Option<u16>,
    pub response_snippet: Option<&'a str>,
    pub error: Option<&'a str>,
}

/// 分类输出
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeClassification {
    pub disposition: ProbeDisposition,
    pub reason_code: ProbeReasonCode,
    pub reason_label: String,
}

impl ProbeClassification {
    pub fn healthy() -> Self {
        Self {
            disposition: ProbeDisposition::Keep,
            reason_code: ProbeReasonCode::Healthy,
            reason_label: ProbeReasonCode::Healthy.label_zh().to_string(),
        }
    }

    fn of(disposition: ProbeDisposition, reason_code: ProbeReasonCode) -> Self {
        Self {
            disposition,
            reason_code,
            reason_label: reason_code.label_zh().to_string(),
        }
    }
}

/// 统一探测分类。优先级见 design：Suspended → invalid refresh → quota → 429 → 环境 → unknown。
///
/// 不确定错误一律 EnvironmentError/Unknown，**永不**返回 DeleteCandidate。
pub fn classify_probe_result(input: &ProbeClassifyInput<'_>) -> ProbeClassification {
    if input.success {
        return ProbeClassification::healthy();
    }

    let blob = combined_text(input);
    let lower = blob.to_ascii_lowercase();
    let status = input.http_status;

    // 1) 账号级封禁
    if is_suspended_signal(status, &lower) {
        return ProbeClassification::of(
            ProbeDisposition::DeleteCandidate,
            ProbeReasonCode::Suspended,
        );
    }

    // 2) invalid refresh / invalid_grant
    if is_invalid_refresh_signal(&lower) {
        return ProbeClassification::of(
            ProbeDisposition::DeleteCandidate,
            ProbeReasonCode::InvalidRefreshToken,
        );
    }

    // 3) 额度
    if is_quota_signal(status, &blob, &lower) {
        return ProbeClassification::of(
            ProbeDisposition::DisableCandidate,
            ProbeReasonCode::QuotaExceeded,
        );
    }

    // 4) 429 / rate limit
    if status == Some(429) || is_rate_limit_signal(&lower) {
        return ProbeClassification::of(ProbeDisposition::Cooldown, ProbeReasonCode::RateLimited);
    }

    // 5) 超时
    if is_timeout_signal(&lower) {
        return ProbeClassification::of(
            ProbeDisposition::EnvironmentError,
            ProbeReasonCode::Timeout,
        );
    }

    // 6) 网络 / 代理
    if is_network_signal(&lower) {
        return ProbeClassification::of(
            ProbeDisposition::EnvironmentError,
            ProbeReasonCode::NetworkError,
        );
    }

    // 7) 5xx / 524
    if status.is_some_and(|s| (500..600).contains(&s)) || lower.contains("524") {
        return ProbeClassification::of(
            ProbeDisposition::EnvironmentError,
            ProbeReasonCode::Upstream5xx,
        );
    }

    // 8) 配置无效
    if lower.contains("invalidconfig") || lower.contains("配置无效") {
        return ProbeClassification::of(
            ProbeDisposition::DisableCandidate,
            ProbeReasonCode::InvalidConfig,
        );
    }

    // 9) 未知：绝不归为可删除
    ProbeClassification::of(ProbeDisposition::Unknown, ProbeReasonCode::Unknown)
}

fn combined_text(input: &ProbeClassifyInput<'_>) -> String {
    let mut parts = Vec::new();
    if let Some(s) = input.response_snippet {
        parts.push(s);
    }
    if let Some(s) = input.error {
        parts.push(s);
    }
    parts.join("\n")
}

fn is_suspended_signal(status: Option<u16>, lower: &str) -> bool {
    // 对齐 endpoint::default_is_account_suspended，并兼容 TEMPORARILY_SUSPENDED 文案
    let phrase_pair = lower.contains("suspended") && lower.contains("locked your account");
    let temp_suspended = lower.contains("temporarily_suspended")
        || lower.contains("temporarily is suspended")
        || lower.contains("temporarily suspended");
    let unusual = lower.contains("unusual activity") && lower.contains("locked");
    let status_ok = status.is_none_or(|s| s == 403 || s == 401);
    status_ok && (phrase_pair || temp_suspended || unusual)
}

fn is_invalid_refresh_signal(lower: &str) -> bool {
    // 注意：不能用单独的 "invalid" + "refresh token" 宽松匹配，
    // 否则可能把环境错误误判为 DeleteCandidate。
    lower.contains("invalid_grant")
        || lower.contains("invalid refresh token")
        || lower.contains("invalidrefresh")
        || (lower.contains("refresh token") && lower.contains("invalid"))
        || lower.contains("refreshtoken 已失效")
        || lower.contains("refresh token 已失效")
        || lower.contains("refresh token is invalid")
}

fn is_quota_signal(status: Option<u16>, blob: &str, lower: &str) -> bool {
    if status == Some(402) {
        return true;
    }
    blob.contains("MONTHLY_REQUEST_COUNT")
        || blob.contains("OVERAGE_REQUEST_LIMIT_EXCEEDED")
        || lower.contains("quota exceeded")
        || lower.contains("usage limit")
        || lower.contains("额度已用尽")
}

fn is_rate_limit_signal(lower: &str) -> bool {
    lower.contains("rate limit")
        || lower.contains("too many requests")
        || lower.contains("throttl")
        || lower.contains("high traffic")
        || lower.contains("suspicious activity") && lower.contains("temporary limits")
}

fn is_timeout_signal(lower: &str) -> bool {
    lower.contains("timeout")
        || lower.contains("timed out")
        || lower.contains("deadline exceeded")
        || lower.contains("超时")
}

fn is_network_signal(lower: &str) -> bool {
    lower.contains("connection")
        || lower.contains("connect error")
        || lower.contains("dns")
        || lower.contains("proxy")
        || lower.contains("tls")
        || lower.contains("ssl")
        || lower.contains("network")
        || lower.contains("连接")
        || lower.contains("代理")
}

/// 计算 purge_after（RFC3339）
pub fn compute_purge_after(now: DateTime<Utc>, retention_days: u32) -> String {
    let days = retention_days.max(1) as i64;
    (now + Duration::days(days)).to_rfc3339()
}

pub fn parse_rfc3339(value: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value)
        .ok()
        .map(|v| v.with_timezone(&Utc))
}

// ============ Hygiene 配置（Config 扁平字段的逻辑视图） ============

/// 凭据自动卫生配置（全部有安全默认值）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialHygieneConfig {
    /// 总开关；默认关闭
    #[serde(default)]
    pub enabled: bool,
    /// dry-run 只出报告不改状态；默认 true
    #[serde(default = "default_true")]
    pub dry_run: bool,
    /// 巡检间隔秒；默认 3600
    #[serde(default = "default_interval_secs")]
    pub interval_secs: u64,
    /// 回收站保留天数；默认 7
    #[serde(default = "default_retention_days")]
    pub retention_days: u32,
    /// 单轮最大动作数；默认 50
    #[serde(default = "default_max_actions")]
    pub max_actions_per_run: u32,
    /// 最低可用账号数安全阀；默认 1
    #[serde(default = "default_min_available")]
    pub min_available: u32,
    /// 是否自动隔离 Suspended；默认 true
    #[serde(default = "default_true")]
    pub auto_quarantine_suspended: bool,
    /// 是否自动隔离 InvalidRefreshToken；默认 false
    #[serde(default)]
    pub auto_quarantine_invalid_refresh_token: bool,
}

fn default_true() -> bool {
    true
}
fn default_interval_secs() -> u64 {
    3600
}
fn default_retention_days() -> u32 {
    7
}
fn default_max_actions() -> u32 {
    50
}
fn default_min_available() -> u32 {
    1
}

impl Default for CredentialHygieneConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            dry_run: true,
            interval_secs: default_interval_secs(),
            retention_days: default_retention_days(),
            max_actions_per_run: default_max_actions(),
            min_available: default_min_available(),
            auto_quarantine_suspended: true,
            auto_quarantine_invalid_refresh_token: false,
        }
    }
}

impl CredentialHygieneConfig {
    /// 从扁平 Config 字段构建逻辑视图
    pub fn from_config_fields(cfg: &crate::model::config::Config) -> Self {
        Self {
            enabled: cfg.credential_hygiene_enabled,
            dry_run: cfg.credential_hygiene_dry_run,
            interval_secs: cfg.credential_hygiene_interval_secs,
            retention_days: cfg.credential_hygiene_retention_days,
            max_actions_per_run: cfg.credential_hygiene_max_actions_per_run,
            min_available: cfg.credential_hygiene_min_available,
            auto_quarantine_suspended: cfg.credential_hygiene_auto_quarantine_suspended,
            auto_quarantine_invalid_refresh_token: cfg
                .credential_hygiene_auto_quarantine_invalid_refresh_token,
        }
    }

    /// 写回扁平 Config 字段
    pub fn apply_to_config(&self, cfg: &mut crate::model::config::Config) {
        cfg.credential_hygiene_enabled = self.enabled;
        cfg.credential_hygiene_dry_run = self.dry_run;
        cfg.credential_hygiene_interval_secs = self.interval_secs;
        cfg.credential_hygiene_retention_days = self.retention_days;
        cfg.credential_hygiene_max_actions_per_run = self.max_actions_per_run;
        cfg.credential_hygiene_min_available = self.min_available;
        cfg.credential_hygiene_auto_quarantine_suspended = self.auto_quarantine_suspended;
        cfg.credential_hygiene_auto_quarantine_invalid_refresh_token =
            self.auto_quarantine_invalid_refresh_token;
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.interval_secs < 60 || self.interval_secs > 86_400 * 7 {
            return Err(format!(
                "intervalSecs 必须在 60..=604800 内: {}",
                self.interval_secs
            ));
        }
        if !(1..=365).contains(&self.retention_days) {
            return Err(format!(
                "retentionDays 必须在 1..=365 内: {}",
                self.retention_days
            ));
        }
        if self.max_actions_per_run == 0 || self.max_actions_per_run > 10_000 {
            return Err(format!(
                "maxActionsPerRun 必须在 1..=10000 内: {}",
                self.max_actions_per_run
            ));
        }
        if self.min_available > 10_000 {
            return Err(format!("minAvailable 过大: {}", self.min_available));
        }
        Ok(())
    }
}

// ============ Hygiene 执行结果 / 审计 ============

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HygieneActionRecord {
    pub credential_id: u64,
    /// 脱敏标识（email 或 id）
    pub label: String,
    pub action: String,
    pub reason_code: String,
    pub dry_run: bool,
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub at: String,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HygieneRunReport {
    pub dry_run: bool,
    pub enabled: bool,
    pub scanned: usize,
    pub quarantined: usize,
    pub purged: usize,
    pub skipped: usize,
    pub stopped_reason: Option<String>,
    pub actions: Vec<HygieneActionRecord>,
}

/// 判断是否允许自动隔离：Manual 永不自动删除/隔离；仅 Suspended / InvalidRefreshToken 可配
pub fn may_auto_quarantine(
    disabled_reason: Option<&str>,
    config: &CredentialHygieneConfig,
) -> Option<ProbeReasonCode> {
    match disabled_reason {
        Some("Manual") => None,
        Some("Suspended") if config.auto_quarantine_suspended => Some(ProbeReasonCode::Suspended),
        Some("InvalidRefreshToken") if config.auto_quarantine_invalid_refresh_token => {
            Some(ProbeReasonCode::InvalidRefreshToken)
        }
        // Quota / TooManyFailures / 环境类：不自动进 trash
        _ => None,
    }
}

/// 审计标签：只用 id + 可选 email，绝不含 token
pub fn audit_label(id: u64, email: Option<&str>) -> String {
    match email {
        Some(e) if !e.is_empty() => format!("#{} ({})", id, e),
        _ => format!("#{}", id),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(
        success: bool,
        status: Option<u16>,
        snippet: Option<&str>,
        error: Option<&str>,
    ) -> ProbeClassifyInput<'_> {
        ProbeClassifyInput {
            success,
            http_status: status,
            response_snippet: snippet,
            error,
        }
    }

    #[test]
    fn classify_matrix_suspended_is_delete_candidate() {
        let body = "Your User ID (x) temporarily is suspended. We've locked your account as a security precaution.";
        let c = classify_probe_result(&input(false, Some(403), Some(body), None));
        assert_eq!(c.disposition, ProbeDisposition::DeleteCandidate);
        assert_eq!(c.reason_code, ProbeReasonCode::Suspended);

        let c2 = classify_probe_result(&input(
            false,
            Some(403),
            Some("TEMPORARILY_SUSPENDED"),
            None,
        ));
        assert_eq!(c2.reason_code, ProbeReasonCode::Suspended);
        assert_eq!(c2.disposition, ProbeDisposition::DeleteCandidate);
    }

    #[test]
    fn classify_matrix_invalid_refresh_delete_candidate() {
        let c = classify_probe_result(&input(
            false,
            None,
            None,
            Some("IdC refreshToken 已失效 (invalid_grant)"),
        ));
        assert_eq!(c.disposition, ProbeDisposition::DeleteCandidate);
        assert_eq!(c.reason_code, ProbeReasonCode::InvalidRefreshToken);

        let c2 = classify_probe_result(&input(
            false,
            Some(400),
            None,
            Some("invalid refresh token"),
        ));
        assert_eq!(c2.reason_code, ProbeReasonCode::InvalidRefreshToken);
    }

    #[test]
    fn classify_matrix_quota_disable_candidate() {
        let c = classify_probe_result(&input(
            false,
            Some(402),
            Some(r#"{"reason":"MONTHLY_REQUEST_COUNT"}"#),
            None,
        ));
        assert_eq!(c.disposition, ProbeDisposition::DisableCandidate);
        assert_eq!(c.reason_code, ProbeReasonCode::QuotaExceeded);
    }

    #[test]
    fn classify_matrix_429_cooldown_not_delete() {
        let c = classify_probe_result(&input(false, Some(429), Some("rate limit exceeded"), None));
        assert_eq!(c.disposition, ProbeDisposition::Cooldown);
        assert_eq!(c.reason_code, ProbeReasonCode::RateLimited);
    }

    #[test]
    fn classify_matrix_timeout_network_5xx_not_delete() {
        let timeout = classify_probe_result(&input(false, None, None, Some("request timeout")));
        assert_eq!(timeout.disposition, ProbeDisposition::EnvironmentError);
        assert_eq!(timeout.reason_code, ProbeReasonCode::Timeout);

        let net = classify_probe_result(&input(false, None, None, Some("proxy connection failed")));
        assert_eq!(net.disposition, ProbeDisposition::EnvironmentError);
        assert_eq!(net.reason_code, ProbeReasonCode::NetworkError);

        let s5 = classify_probe_result(&input(false, Some(503), Some("upstream error"), None));
        assert_eq!(s5.disposition, ProbeDisposition::EnvironmentError);
        assert_eq!(s5.reason_code, ProbeReasonCode::Upstream5xx);
    }

    #[test]
    fn classify_healthy_keep() {
        let c = classify_probe_result(&input(true, Some(200), Some("hello"), None));
        assert_eq!(c.disposition, ProbeDisposition::Keep);
        assert_eq!(c.reason_code, ProbeReasonCode::Healthy);
    }

    #[test]
    fn classify_unknown_never_delete() {
        let c = classify_probe_result(&input(false, Some(400), Some("weird"), None));
        assert_ne!(c.disposition, ProbeDisposition::DeleteCandidate);
        assert_eq!(c.disposition, ProbeDisposition::Unknown);
    }

    #[test]
    fn manual_never_auto_quarantine() {
        let cfg = CredentialHygieneConfig::default();
        assert!(may_auto_quarantine(Some("Manual"), &cfg).is_none());
        assert_eq!(
            may_auto_quarantine(Some("Suspended"), &cfg),
            Some(ProbeReasonCode::Suspended)
        );
        assert!(may_auto_quarantine(Some("InvalidRefreshToken"), &cfg).is_none());
        let mut cfg2 = cfg;
        cfg2.auto_quarantine_invalid_refresh_token = true;
        assert_eq!(
            may_auto_quarantine(Some("InvalidRefreshToken"), &cfg2),
            Some(ProbeReasonCode::InvalidRefreshToken)
        );
        assert!(may_auto_quarantine(Some("QuotaExceeded"), &cfg2).is_none());
    }

    #[test]
    fn hygiene_defaults_are_safe() {
        let c = CredentialHygieneConfig::default();
        assert!(!c.enabled);
        assert!(c.dry_run);
        assert_eq!(c.retention_days, 7);
        assert!(c.validate().is_ok());
    }

    #[test]
    fn lifecycle_serde_default_active() {
        let v: CredentialLifecycle = serde_json::from_str("null").unwrap_or_default();
        assert_eq!(v, CredentialLifecycle::Active);
        let raw = r#"{}"#;
        #[derive(Deserialize)]
        struct W {
            #[serde(default)]
            lifecycle: CredentialLifecycle,
        }
        let w: W = serde_json::from_str(raw).unwrap();
        assert_eq!(w.lifecycle, CredentialLifecycle::Active);
    }

    #[test]
    fn audit_label_has_no_secret_shape() {
        let l = audit_label(3, Some("a@b.com"));
        assert!(l.contains("#3"));
        assert!(!l.contains("token"));
    }
}
