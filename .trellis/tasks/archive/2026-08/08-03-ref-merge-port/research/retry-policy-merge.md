# RetryMode / RetryPolicy 合并研究

## 1. 参考配置与 Admin

**类型**（`参考/.../src/model/config.rs`）：

```text
RetryMode: Failover(default) | Turbo | Fast | Balanced | Steady | Polite | Custom
RetryPolicy {
  rate_limit_cooldown_ms,
  max_request_retries,
  base_backoff_ms,
  max_backoff_ms,
  credential_switch_on_429,
  respect_retry_after,
}
```

**Failover 预设**（对齐「当前式」语义意图）：
- cooldown 0、max_request_retries 3、base 1000、max 8000  
- `credential_switch_on_429: true`  
- `respect_retry_after: false`  

**硬顶**：
- `MAX_TOTAL_RETRIES = 4`（Failover 模式用）  
- `MAX_POLICY_TOTAL_RETRIES = 30`（非 Failover：`total_creds * max_request_retries` 封顶）  

**Admin**：
- `GET/PUT /api/admin/config/retry-policy`  
- DTO：`RetryPolicyResponse` / `SetRetryPolicyRequest`（handlers + service ~2032）

Provider：`effective_retry_policy()` → `max_retries()`；429 分支看 `retry_mode` 与 `credential_switch_on_429`。

## 2. 当前行为（0.7.4）

| 常量/函数 | 位置 | 值/行为 |
|-----------|------|---------|
| `MAX_RETRIES_PER_CREDENTIAL` | provider | 3（与参考同） |
| `MAX_TOTAL_RETRIES` | provider:32 | **4** |
| `max_retries` | call_api_with_retry | `(total_in_group * 3).min(4)` |
| `retry_delay` | provider | 通用指数退避 |
| `retry_delay_throttle` | provider | 429 更长退避 |
| 普通 408/429/5xx | provider ~831 | **退避重试，不禁用、通常不换号** |
| 账号级 429 | ~742 | 冷却 + 换号（account_throttle 开关） |
| Config | — | **无** retry_mode / retry_policy 字段 |

注释明确：429 多为账号级配额，过大重试会连环撞墙 → 故硬顶偏小。

## 3. 默认对齐方案（行为 == 现状）

引入字段时：

| 字段 | 默认 | 说明 |
|------|------|------|
| `retryMode` | `failover` | 与参考 default 同名；**实现路径绑定到当前固定公式** |
| `retryPolicy` | `None` | 仅 custom 使用 |
| Failover 下 max_retries | **保持** `(n*3).min(4)` | 不要改成参考 policy 的另一套除非数值验证一致 |
| Failover 下 429 换号 | **保持现状**（普通 429 不换号；仅 account_throttled 换） | 参考 Failover 的 `credential_switch_on_429:true` **不能原样当默认**，否则改变 0.7.4 语义 |

推荐语义分层：
1. **Mode=Failover（默认）**：完全走当前硬编码路径（或 policy 数值校准到与 `retry_delay*` 一致后仍 `switch_on_429=false` for ordinary 429）  
2. **其它 mode**：才启用 policy 放大预算 + 可选换号，仍受 `MAX_POLICY_TOTAL_RETRIES` 类硬顶  

## 4. 必须保留的硬顶

- Failover/默认：`MAX_TOTAL_RETRIES = 4`  
- 非默认：`MAX_POLICY_TOTAL_RETRIES ≤ 30`（可配置但不可去掉上界）  
- 不因 429 无界重试  
- `should_retry_locally` / 显式 Retry-After 立即返回客户端 的路径保留  

## 5. 与 fallback_chain 的 attempt 预算

参考实现：fallback 环在 attempt 循环**内部**，成功直接 return；失败不 `continue` 增加 attempt 计数逻辑上「同 attempt 多桶」。

合并规则：
- fallback **不**增加 `attempt`  
- fallback **不**消耗 `max_retries` 额外次数  
- 仅主端点失败且链失败后，才 `attempt+1` / sleep  

## 6. Admin + serde 计划

1. `config.rs` 增加 `RetryMode`/`RetryPolicy` + `serde(default)`  
2. `token_manager` 或 config 热更新：`get/set_retry_policy`（可移植参考）  
3. Admin routes 镜像参考  
4. UI 可第二波；API 先行  

## 7. 激进默认风险

| 模式 | 风险 |
|------|------|
| Turbo/Fast | 短退避高次数 → 加速 429 / 封号 |
| credential_switch_on_429=true 作默认 | 与当前「普通 429 不换号」相反，放大池抖动 |
| 去掉硬顶 | 高峰连环撞墙 |

## 8. Spec

- `.trellis/spec/backend/error-handling.md`  
- `.trellis/spec/backend/credential-scheduling.md`  

## 9. 工作量 / 阶段

- **优先级：P1**  
- **工作量：M**  
- **阶段：C**（建议在 B fallback 之后；骨架可与 B 并行设计）  
- 默认必须零回归；Admin 改 mode 才改变行为  
