# 账号治理后端与前端技术设计

## 1. 设计目标与决策

本设计把凭据治理拆成一条统一链路：

```text
探测/真实请求结果
  -> 后端统一分类 ProbeDisposition
  -> P0 手动处置（删除/禁用）
  -> P1 自动隔离（quarantine/trash）
  -> 回收期结束后 purge
  -> P2 按导入批次统计、体检和整批处置
```

已确认的产品决策：

- 自动清理优先进入回收站，默认保留 7 天；到期才硬删除。
- P0 测试结果页允许管理员确认后直接硬删除；不把硬删除默认变成静默自动动作。
- `TEMPORARILY_SUSPENDED` / `Suspended` 是永久/准永久账号失败，进入 P0 删除候选；P1 默认进入回收站。
- `QuotaExceeded`、代理/网络/超时、5xx、单次 429 不自动硬删。
- `Manual` 是人工保持，自动卫生任务不删除。
- 自动清理默认关闭或 dry-run，必须有单次上限、最低可用数、审计和关闭开关。

## 2. 现状证据

- 测试响应链：`POST /api/admin/credentials/{id}/test` → `src/admin/handlers.rs:158-172` → `src/admin/service.rs:1017-1051` → `src/kiro/provider.rs:384-458`。返回 `success`、`latencyMs`、`httpStatus`、`endpoint`、`responseSnippet`、`error`，没有分类或处置字段。
- 测试是 pin 测：`src/kiro/token_manager.rs:1876-1890`；禁用账号不可测；失败不会累计普通 failure，成功会记录 success。
- 当前删除：`src/kiro/token_manager.rs:4036-4080` 只验证 id 存在即可硬删除，清理缓存/统计并持久化；`src/admin/service.rs:1463-1475` 还清余额缓存和 traces。
- 当前禁用/恢复：`src/kiro/token_manager.rs:3076-3099` 将手动禁用标成 `Manual`；`3256-3270` 的 reset 清健康计数但拒绝 `InvalidConfig`。
- 当前自愈：`src/kiro/token_manager.rs:2660-2739` 只复活 `TooManyFailures`；`Suspended` 等不自愈。
- 前端测试弹窗：`admin-ui/src/components/credential-response-test-dialog.tsx:107-321` 只有二值状态和展示，无处置动作、无列表 invalidate。
- 前端已有多选删除：`admin-ui/src/components/dashboard.tsx:518-554`；单卡禁用通过 `useSetDisabled`；凭据 query key 是 `['credentials']`，约 30 秒轮询（`admin-ui/src/hooks/use-credentials.ts:31-36`）。
- 后台任务模式：`src/main.rs:248-262` 的每日清理、`src/admin/service.rs:1100-1116` 的余额刷新；配置写回使用 `MultiTokenManager::update_config_file`（`src/kiro/token_manager.rs:1458-1473`），凭据使用 `persist_credentials` 原子写盘（约 `2177-2225`）。
- 批量导入：`POST /api/admin/credentials/batch-import`（`src/admin/router.rs:80`、`handlers.rs:248-343`），SSE 有界并发；当前没有持久化 `batch_id`，验活失败会硬删回滚。

## 3. 统一失败分类契约

新增后端可复用分类模块（建议 `src/admin/credential_governance.rs` 或放入现有 admin/domain 模块），禁止前端自行解析 reason 正则作为长期方案。

```rust
#[serde(rename_all = "camelCase")]
pub enum ProbeDisposition {
    Keep,
    DeleteCandidate,
    DisableCandidate,
    Cooldown,
    EnvironmentError,
    Unknown,
}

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
```

对外 JSON 至少增加：

```json
{
  "id": 44,
  "success": false,
  "disposition": "deleteCandidate",
  "reasonCode": "suspended",
  "reasonLabel": "账号被上游暂时封禁",
  "httpStatus": 403
}
```

分类优先级：

1. `TEMPORARILY_SUSPENDED`、`Suspended`、locked/unusual activity 等账号级 403 → `DeleteCandidate/Suspended`。
2. 明确 invalid grant / invalid refresh token → `DeleteCandidate/InvalidRefreshToken`（若支持重登则 UI 同时提供“禁用待重登”）。
3. 402 / quota exhausted → `DisableCandidate/QuotaExceeded`。
4. 429 → `Cooldown/RateLimited`，不能因一次 429 删除。
5. 网络、代理、timeout、5xx、解析失败 → `EnvironmentError` 或 `Unknown`，不自动处置。
6. 2xx → `Keep/Healthy`。

测试响应、导入体检、真实请求失败记录和 P1 清理都消费同一枚举/分类函数。

## 4. 生命周期与持久化

保持旧 `disabled` / `disabled_reason` 兼容，同时新增治理字段；不引入新数据库。

建议 `KiroCredentials` 与 `CredentialEntry` 增加：

```rust
#[serde(default)]
pub lifecycle: CredentialLifecycle, // active | quarantine | trash
#[serde(default)]
pub quarantined_at: Option<String>,
#[serde(default)]
pub purge_after: Option<String>,
#[serde(default)]
pub quarantine_reason: Option<String>,
#[serde(default)]
pub import_batch_id: Option<String>,
```

`CredentialLifecycle::Active` 为默认，旧 credentials.json 无字段时自动迁移。进入 quarantine/trash 时必须同时令调度不可用（沿用 `disabled` 或在 availability filter 中显式排除），恢复时清除生命周期时间字段；`purged` 不落盘，硬删除即从池移除。

重要不变量：

- `Manual` 不被自动卫生任务删除。
- `Suspended` 可进入 trash，但不进入 self-heal。
- 任何写入都经 `MultiTokenManager` API 和 `persist_credentials`，不在 handler 里直接写 credentials.json。
- 回收站记录仍需保留恢复所需的非敏感账号字段；日志和审计绝不写 token、secret 或完整 API key。

## 5. P0 API/UI 数据流

1. pin test service 调 provider 得到 HTTP/body/error。
2. 后端分类并映射到 `CredentialResponseTestResponse`。
3. 前端结果行显示分类；默认勾选 `deleteCandidate`，不勾选 environment/cooldown。
4. 管理员选择“删除”或“禁用”并确认数量/原因。
5. P0 可复用现有 `DELETE /credentials/{id}` 与 `POST /credentials/{id}/disabled`，先以逐项 mutation 实现；后续可替换批量 endpoint。
6. 成功项从结果行移除/标记已处置，并 invalidate `['credentials']`；部分失败保留错误信息。

删除操作不应默认要求先禁用，因为当前实际 delete API 无此门禁；若未来加门禁，必须同时更新前端流程和 `classify_delete_error` 死分支。

## 6. P1 配置、tick、回收站

新增 `CredentialHygieneConfig`（或等价扁平 Config 字段），全部 `serde(default)`：

- `enabled: bool`，默认 `false`
- `dry_run: bool`，默认 `true`
- `interval_secs: u64`，默认 3600
- `retention_days: u32`，默认 7
- `max_actions_per_run: u32`，默认 50
- `min_available: u32`，默认 1
- `auto_quarantine_suspended: bool`，默认 true
- `auto_quarantine_invalid_refresh_token: bool`，默认 false

后台 tick 复用 `tokio::spawn` + `sleep`/`interval`，每轮：读取热配置 → 枚举 snapshot → 分类 → 先 dry-run/安全阀判断 → quarantine → 到期 purge。任务失败只 warn，不得退出主进程；必须防止重入（单轮锁或 tick 串行）。

安全阀：单轮 action 数超过上限停止；执行前后可用数低于 `min_available` 停止；dry-run 只写审计/报告；配置关闭立即跳过。

建议 Admin API：

- `GET /config/credential-hygiene`
- `PUT /config/credential-hygiene`
- `GET /credentials/trash`
- `POST /credentials/{id}/restore`
- `DELETE /credentials/{id}/purge`（明确确认）
- `POST /credentials/hygiene/run`（手动 dry-run/执行）

## 7. P2 导入批次

服务端生成 UUID `batch_id`，扩展 SSE 事件和 summary；每个成功凭据写 `import_batch_id`。新增轻量 `import_batches.json`（若不希望旁路文件，也可先只存凭据字段并从池聚合），记录 batch label、created_at、状态和成功/重复/失败/回滚计数，不写敏感 token。

导入体检只对 batch 内账号调用 P0 分类，默认限并发；整批处置使用同一 action API。P2 UI 先做批次列表/筛选/质量摘要/整批处置，不把健康评分或 ML 作为依赖。

## 8. 兼容、迁移与回滚

- 旧 credentials.json/config.json 无新增字段时按默认值加载，不需要手工迁移。
- 新字段写回前应使用现有原子临时文件 + rename。
- 若 P1 出现问题，关闭 hygiene 开关即可停止 tick；恢复动作清除 trash 状态；硬删前保留显式确认。
- P0 分类字段向前兼容：前端对缺字段按 `unknown` 展示，不把缺字段当永久失败。
- 部署顺序：后端 DTO/字段 → 前端类型/UI → P1 tick → P2 batch；旧二进制可继续读取新增字段（serde 默认）。

## 9. 并行实现边界

- Backend agent：负责 Rust 分类契约、生命周期字段、P0/P1 API、hygiene tick、P2 batch backend 与测试；不改 `admin-ui/`。
- Frontend P0 agent：只改测试响应处置结果页及其 API/types/hooks 连接；不改 Rust，不负责回收站/批次页面。
- Frontend P1/P2 agent：负责回收站、治理配置、批次列表/筛选/整批处置 UI 与对应前端 API；不改 Rust；若与 P0 共享文件，优先新增模块，最后由主会话整合。
