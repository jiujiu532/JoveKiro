# 定时、持久化与导入研究

## 关键证据

- `src/main.rs:248-262` 已有启动后 60s、之后每 24h 的 usage/trace 清理；余额刷新 `src/admin/service.rs:1100-1116` 是 Arc + tokio spawn 周期模板。
- Config 字段集中在 `src/model/config.rs:229-432`，默认/新增字段需 serde(default)；运行时更新统一走 `MultiTokenManager::update_config_file`（`token_manager.rs:1458-1473`）。
- credentials 读取支持单对象/数组；`persist_credentials` 约在 `token_manager.rs:2177-2225`，有 persist_lock、tmp+rename；新增生命周期字段应进入 snapshot。
- 批量导入路由 `src/admin/router.rs:80`，handler `handlers.rs:248-343`，SSE 有界并发；`BatchImportRequest` 没有持久化 batch id，导入验活失败会调用删除回滚。
- `AddCredentialRequest` 支持 groups/source_channel 等字段；KAM 导入在 `admin-ui/src/components/kam-import-dialog.tsx`，普通批导入在 `batch-import-dialog.tsx`，两者字段面不完全相同。

## 规划结论

P1 tick 复用现有 tokio 周期任务模式，串行防重入，失败只 warn；配置默认 off/dry-run，含 interval/retention/max/min。回收站状态和时间字段随 credentials 原子持久化，不引入第二数据库。P2 由服务端生成 batchId，SSE/summary 返回并把 import_batch_id 写入凭据；先做轻量批次聚合/筛选，体检复用 P0 分类。
