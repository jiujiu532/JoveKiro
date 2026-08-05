# 后端账号生命周期研究

## 关键证据

- 测试链：`src/admin/router.rs:91` → `src/admin/handlers.rs:158-172` → `src/admin/service.rs:1017-1051` → `src/kiro/provider.rs:384-458` → `src/kiro/token_manager.rs:1876-1890`。
- `CredentialResponseTestResponse` 位于 `src/admin/types.rs:423-436`，当前只有 success/latency/httpStatus/endpoint/responseSnippet/error。
- pin 测禁用账号会失败（`token_manager.rs:1883-1885`），失败不累计普通 failure，成功才 report success（`provider.rs:439-441`）。
- `delete_credential` 位于 `token_manager.rs:4036-4080`，实际只要求 id 存在；会切换 current、清缓存、持久化、保存统计。Admin 层 `service.rs:1463-1475` 还清余额/trace。
- `set_disabled` 为 `Manual` 并清自愈 streak（`token_manager.rs:3076-3099`）；`reset_and_enable` 拒绝 InvalidConfig、恢复其他原因（`3256-3270`）。
- DisabledReason 定义在 `token_manager.rs:941-956`；self-heal `2660-2739` 只复活 TooManyFailures，Suspended/Quota/InvalidRefreshToken 等不复活。

## 规划结论

P0 通过 DTO 增加统一 disposition/reasonCode，复用现有 delete/disabled 操作；P1 增加 lifecycle/quarantine/purge 字段和 manager API，不能让 handler 直接写 credentials.json。保留旧字段兼容，Manual 不自动删除，Suspended 不自愈。测试覆盖分类矩阵、状态迁移、delete/restore/purge、旧 JSON 和安全阀。
