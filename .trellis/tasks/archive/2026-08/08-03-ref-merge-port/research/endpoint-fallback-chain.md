# 多端点 + fallback_chain 合并研究

> 证据日期：2026-08-03 · 只读对比  
> 参考：`参考/kiro.rs-admin-master` · 当前：`JoveKiro` 0.7.4

## 1. 参考端点清单

| 名称常量 | 文件 | 协议族 | fallback_chain（同协议） |
|----------|------|--------|--------------------------|
| `ide` | `endpoint/ide.rs` | IDE | `runtime` → `codewhisperer` → `amazonq` |
| `runtime` | `endpoint/runtime.rs` | IDE | `ide` → `codewhisperer` → `amazonq` |
| `codewhisperer` | `endpoint/codewhisperer.rs` | IDE | `runtime` → `ide` → `amazonq` |
| `amazonq` | `endpoint/amazonq.rs` | IDE | `runtime` → `ide` → `codewhisperer` |
| `cli` | `endpoint/cli.rs` | CLI | `runtime_cli` |
| `runtime_cli` | `endpoint/runtime_cli.rs` | CLI | `cli` |

Trait 默认：`KiroEndpoint::fallback_chain() -> &[]`（`endpoint/mod.rs`）。

**触发条件**（`provider.rs` ~1288）：主端点返回 `408 | 429 | 5xx` 后，**同 credential** 沿链 `execute_api_request`；成功 2xx 即返回。

**硬约束（参考注释）**：
- 链内**必须同协议**（IDE↔IDE，CLI↔CLI），否则改写凭据身份
- 必须在 **account_throttle / 普通瞬态重试之前**
- 524 / gateway timeout：**不进** fallback 链，快速失败
- 链内：**不耗 attempt、不退避、不换号**
- 链全失败：落回原始主端点响应体分类（账号风控 / 普通瞬态）

独立限流桶依据（参考注释）：`q.amazonaws.com` / `runtime.kiro.dev` / `codewhisperer.amazonaws.com` 实测可互备。

## 2. 当前端点与失败路径

**仅 2 端点**：`ide` + `cli`（`src/kiro/endpoint/{ide,cli}.rs`）。**无** `fallback_chain` trait 方法。

`call_api_with_retry`（`src/kiro/provider.rs:477+`）当前顺序（成功后 return）：

1. `acquire_context(model, group)`  
2. `ensure_profile_arn`  
3. `endpoint_for` + 直接 POST（未抽 `execute_api_request`）  
4. 成功 → `report_success_for_request`  
5. 402 月配额 → 禁用并换号  
6. 400 → 立即失败  
7. 401/403 → suspended 检测 / force-refresh / `report_failure_for_request`  
8. **429 + account_throttled** → 冷却换号（可因 Retry-After 直接返回）  
9. client_validation_error → 立即失败  
10. **524 / gateway timeout** → 立即失败  
11. **408/429/5xx 瞬态** → 退避重试（**同路径、不换桶、通常不换号**）  
12. 其它 4xx / 未知 → 失败或兜底重试  

预算：`max_retries = (total_in_group * MAX_RETRIES_PER_CREDENTIAL).min(MAX_TOTAL_RETRIES)`，`MAX_TOTAL_RETRIES=4`。

## 3. 合并后必须控制流

```
acquire → ensure_profile → execute(primary)
  ├ success → report_success
  ├ 402 quota / 400 / client_validation / 524 → 既定快路径
  ├ 401/403 suspended|auth → 既定
  ├ 408|429|5xx:
  │    emit primary attempt
  │    for fb in fallback_chain():          # 同号、不计 attempt
  │        execute(fb) → 2xx? return success
  │    then:
  │      if account_throttled → throttle/switch (现逻辑)
  │      else ordinary transient backoff / optional switch
  └ other → existing
```

**禁止**：把 fallback 放在 account_throttle 之后（参考注释明确：否则永远轮不到备用桶）。

## 4. 文件级移植图

| 动作 | 路径 |
|------|------|
| 新增 | `src/kiro/endpoint/{runtime,codewhisperer,amazonq,runtime_cli}.rs`（分期） |
| 改 | `src/kiro/endpoint/mod.rs`：trait + `fallback_chain` 默认 `[]` |
| 改 | `src/kiro/endpoint/ide.rs` / `cli.rs`：补链（cli→runtime_cli 需 runtime_cli 存在） |
| 改 | `src/kiro/provider.rs`：注册 endpoints；抽 `execute_api_request`；插入 fallback 块 |
| 改 | `src/main.rs` / provider 构造：注册新 endpoint |
| 可选 Config | `endpointFallbackEnabled`（默认 true 或分阶段） |
| **禁止整盖** | `provider.rs` / `token_manager.rs` |

## 5. 与 self-heal / suspended / throttle

| 机制 | 交互 |
|------|------|
| suspended (403) | **不走** fallback；保持当前立即禁用 |
| account_throttle (429 suspicious) | fallback **先于** throttle；链成功则**不要** cooldown 该号 |
| self-heal | 仅在 acquire 无可用号时；fallback 不替代 self-heal |
| 普通 429 | 链失败后才退避；可选再换号（RetryPolicy） |

## 6. 分期启用建议

| 阶段 | 内容 | 理由 |
|------|------|------|
| B0 | trait + 空链 + 抽 execute | 无行为变化 |
| B1 | 注册 `runtime`（IDE）+ ide↔runtime 互备 | 独立域名，收益最大、风险可控 |
| B2 | `codewhisperer` / `amazonq` | 扩 IDE 链 |
| B3 | `runtime_cli` + cli 链 | 需验证 CLI 协议一致性 |

**不要**一次默认开满 6 端点而不测。

## 7. 测试与风险

**测试**：
- 主 429 → 备用 200：同 credential_id，trace 含两跳  
- 链全失败 → 进入 account_throttle 或 transient  
- 524 不进链  
- suspended 不进链  
- CLI 凭据不降级到 IDE endpoint  

**风险**：
- 协议混用导致鉴权/body 错误  
- 未抽 execute 复制粘贴双路径漂移  
- fallback 成功仍 report 失败  
- 与 force-refresh / profileArn 占位冲突  

## 8. 相关 Spec

- `.trellis/spec/backend/credential-scheduling.md`  
- `.trellis/spec/backend/error-handling.md`  
- `.trellis/spec/backend/directory-structure.md`  

## 9. 工作量 / 优先级

- **优先级：P0**  
- **工作量：L**（B1 可先 M）  
- **推荐首波：A + B1**（pin test + ide↔runtime）  
