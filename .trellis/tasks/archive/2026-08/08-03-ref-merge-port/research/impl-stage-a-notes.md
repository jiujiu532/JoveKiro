# Stage A 实现笔记（pin credential test）

> 日期：2026-08-03 · 范围：仅 Stage A（+ 可选 DELETE traces）

## 已实现

### 1. `MultiTokenManager::acquire_context_for_id`

- 文件：`src/kiro/token_manager.rs`
- 行为：按 id 查找 → 缺失/禁用失败 → `try_ensure_token`
- **不**更新 `current_id`（不污染负载均衡）
- 未引入 in_flight / least_conn（当前主路径无对应计数器）

### 2. `KiroProvider::test_credential_response`

- 文件：`src/kiro/provider.rs`
- 构建最小 `hello` `KiroRequest`
- 路径：`acquire_context_for_id` → `ensure_profile_arn` → `execute_api_request`（复用 B 阶段已抽出的 POST 构建）
- 模型：`map_model`（失败则原样透传）
- 结果：`CredentialTestResult`（id/model/success/status/latency/endpoint/snippet/error）
- 脱敏：响应体经 `readable_response_snippet_from_bytes` + `truncate_snippet`，不回传 token

### 3. Admin 栈

| 层 | 内容 |
|----|------|
| types | `CredentialResponseTestRequest` / `CredentialResponseTestResponse`（含 `endpoint`） |
| service | `test_credential_response`；默认模型 `claude-sonnet-4-6`；`validate_model_id` |
| handlers | `POST /credentials/{id}/test` |
| router | 注册上述路由 |

错误映射：`classify_balance_error` 对「不存在」→ 404，「已禁用」→ 400 InvalidCredential。

### 4. 可选：DELETE traces

- `TraceStore::clear_all`
- `DELETE /api/admin/traces` → `{ cleared: N }`
- 单测：`clear_all_removes_everything`

### 5. 单测

- `acquire_context_for_id_returns_api_key_token_without_changing_current`
- `acquire_context_for_id_rejects_missing_and_disabled`
- `readable_response_snippet_*`（provider）
- `clear_all_removes_everything`（trace_db）

## 验证

本机 implement agent 环境 **无 `cargo`/`rustc`**，未能执行 `cargo test` / `cargo check`。

建议主会话或后续 agent：

```bash
cargo test acquire_context_for_id
cargo test clear_all_removes
cargo test readable_response_snippet
cargo test --package kiro-rs
```

## 与 B/C 并存说明

工作区在 Stage A 进行时已存在部分 B/C 增量（`runtime` endpoint、`fallback_chain`、`RetryMode`/`RetryPolicy`、`execute_api_request` 等）。  
Stage A 的 pin 测**主动复用**了已存在的 `execute_api_request`，避免双路径漂移。  
本 Stage **未**整文件覆盖 provider/token_manager。

## 回滚

- 删路由 `POST /credentials/{id}/test`、`DELETE /traces`
- 可保留 `acquire_context_for_id`（B/C/Admin 其它 pin 路径仍有用）

## Follow-up（B/C）

- B：fallback 环顺序、524 不进链、acquire available+cap 单测
- C：Admin GET/PUT retry-policy；Failover 默认零回归
- UI：credentials 列表 pin 测按钮（本 Stage 仅 API）
