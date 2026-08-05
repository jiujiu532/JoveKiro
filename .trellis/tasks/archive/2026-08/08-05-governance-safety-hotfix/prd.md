# 账号治理安全热修

## Goal

修复已审查确认的账号治理安全与可靠性缺陷，使批次恢复、hygiene 执行、主列表清理、禁用原因及导入批次元数据持久化都遵守 lifecycle / dry-run / 回收站不变量，同时保持现有 Admin API 与 JSON 兼容。

## Background

父任务 `08-05-recent-changes-deep-review` 的 `research/deep-review-report.md` 对 `704ede0` 落地代码确认了 C1–C3、M1–M2。热修需要覆盖后端生命周期门禁、前端危险操作及批次文件写入；不混入结构重构。

## Requirements

### R1 — 批次恢复只能启用 Manual-disabled active 凭据

- `dispose_import_batch(action="restore")` 对 `active + disabled + disabledReason=Manual` 允许调用 `set_disabled(false)`。
- 对 `quarantine` / `trash` 保持通过 `restore_credential` 恢复。
- 对 `active + disabled + 系统原因`（如 Suspended、InvalidRefreshToken）不得重新启用，单项错误须出现在批次响应 `errors` 中并保持原状态。

### R2 — 手动禁用不得抹掉系统禁用原因

- 对已 disabled 且 reason 为系统原因的凭据再次调用 `set_disabled(id, true)`，必须保留系统原因。
- 从 enabled 手动禁用、或 reason 缺失/已是 Manual 时，应记录 Manual。
- 原有非 active 禁止启用、启用时清健康状态的语义保持不变。

### R3 — Hygiene UI 的确认、请求与实际 dryRun 一致

- 强制 dry-run 发送 `{ dryRun: true }`。
- 「按配置执行」发送 UI 当前确认所依据的 `{ dryRun: draft.dryRun }`，不得发空对象并交由未知服务端热配置决定。
- 不改变 hygiene API、hook、类型或 query invalidation 的公开契约。

### R4 — 主列表清除禁用凭据不得硬删 recycle 条目

- 清除操作只调用普通 DELETE 于 disabled 且 lifecycle 为 active 的凭据。
- lifecycle 缺失视为 active，兼容旧后端；未知/非 active lifecycle 默认不清理。
- trash / quarantine 凭据必须保留给治理页 restore/purge 流程。

### R5 — 导入批次元数据避免同进程丢写与 Windows 删除空窗

- 多个 batch import 请求并行 start/finalize 时，重载 `import_batches.json` 不丢批次或最终状态。
- 写入临时文件须同进程唯一；失败路径清理临时文件。
- Windows 替换不能 `remove_file(target)` 后再 rename，避免崩溃时目标消失；替换失败应尽力恢复旧文件。
- 不新增依赖、不改变 SSE / HTTP / JSON 字段、也不承诺跨进程多实例写入协调。

## Constraints

- 范围只含 C1–C3、M1–M2；不实施 axios 合并、`min_available` 调整、`AdminService` / `MultiTokenManager` / dashboard 拆分，亦不处理 M3–M5。
- 不使用 Docker、不 push。
- 本机无 cargo/rustc 时，必须如实记录 Rust 测试未执行；前端至少运行 `bun run build`。
- 修改后更新 backend / frontend code-spec，且仅暂存本任务文件并本地提交。

## Acceptance Criteria

- [x] 批次 restore 的系统禁用账号保持 disabled，Manual active 账号可恢复，recycle 账号仍走 restore；已添加 Rust regression tests（本机无 Rust 工具链，未执行）。
- [x] 重复 disable 不覆盖 Suspended 等系统 reason；已添加 Rust regression tests（本机无 Rust 工具链，未执行）。
- [x] hygiene 两条操作发送明确的 dryRun，确认语义与请求体一致；`bun run build` 通过。
- [x] 清除禁用只删除 active 项，且 lifecycle 缺失仍兼容为 active；`bun run build` 通过。
- [x] 并发 import batch start/finalize 后持久化重载完整、目标 JSON 存在合法且无临时残留；已添加 Rust regression tests（本机无 Rust 工具链，未执行）。
- [x] `.trellis/spec/backend/credential-governance.md` 与 `.trellis/spec/frontend/api-and-state.md` 反映最终行为与测试点。
- [x] 使用 `core.whitespace=...,cr-at-eol` 的 `git diff --check` 通过；Rust 未执行原因已记录；待本地提交，不 push。

## Out of Scope

- 对普通 DELETE endpoint 追加 recycle 后端硬门禁。
- 跨进程文件锁、数据库迁移、SSE/DTO 改版。
- axios 共享客户端、治理面板抽象、大文件拆分和 UI 重设计。
