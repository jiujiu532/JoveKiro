# 执行计划：账号治理安全热修

## 前置

- 当前主仓必须包含 `704ede0` 的治理文件；不使用早于该提交的 agent worktree 做实现。
- 读取本任务 manifests、PRD、设计和父任务审查报告。
- 保持其他未跟踪工具目录不纳入暂存。

## 并行工作包

### A — 后端 lifecycle 语义（M1 → C1）

1. 在 `src/kiro/token_manager.rs` 修复 `set_disabled(true)` 的 reason 保留规则并添加测试：系统 reason 重复 disable 不变；enabled→disable 为 Manual；enable 清 reason。
2. 在 `src/admin/service.rs` 将 batch snapshot 加入 disabled reason，限制 restore；添加 Manual / Suspended / trash 回归测试。
3. 检查批次 per-item errors 与 `classify_error` 仍返回业务可读信息。

### B — 导入批次持久化（M2）

1. 在 `src/admin/import_batches.rs` 加 persist lock 与唯一 tmp 命名。
2. 用 backup/rollback 替代 remove-target 空窗；确保 tmp/bak 清理。
3. 添加 concurrent start/finalize reload、连续覆盖、合法 JSON、无残留测试。

### C — 前端危险操作门禁（C2 + C3）

1. 在 hygiene 面板让确认、payload 同源，并保持 forced dry-run 行为。
2. 在 dashboard 以同一 active-disabled 谓词驱动计数和 clear-all 集合。
3. 不动 API/hook/types，运行 `bun run build`。

## 收敛与检查

1. 在主仓顺序合并 A、B、C；确认仅五个产品文件和必要 specs/tests 改动。
2. 用 CodeGraph 复核 dispose restore、set_disabled、hygiene run、dashboard clear-all、ImportBatchManager 调用路径。
3. 若 cargo/rustc 可用，执行相关 test filter；本机缺失时记录“未执行”，不得伪称通过。
4. 总是执行 `cd admin-ui && bun run build`、`git diff --check`。
5. 更新 `credential-governance.md` 与 `api-and-state.md`，明确批次 Manual restore、reason preservation、显式 dryRun、recycle 不可普通批量删除及 import batch 持久化测试。
6. 复审所有 C1–C3/M1–M2，用 `trellis-check` 验证，不扩大范围。

## 手动冒烟矩阵

| 场景 | 预期 |
|---|---|
| 批次 active + Manual disabled restore | enabled，acted 计数增加 |
| 批次 active + Suspended disabled restore | per-item errors，disabled/reason 不变 |
| 批次 trash restore | 通过 `restore_credential` 成为 active |
| 系统禁用后再次 disable | reason 保留为系统原因，hygiene 仍可识别 |
| 服务端 dryRun 与 UI stale draft 不同 | 请求 body 仍明确等于 draft 确认值 |
| clear-all 含 active disabled 与 trash | 仅 active 项发普通 DELETE |
| 两个 batch import 并行 | reload 后两批均存在，状态没有倒退 |

## 风险点与回滚

- 持久化替换必须同目录、持 persist_lock 全程串行；若替换失败，优先还原 backup、记录 warn。
- 系统禁用无法经批次 restore 恢复是有意安全门禁；错误信息要指向单条明确恢复流程。
- 本轮单 commit；若回滚，回退该 commit，不影响 API/schema。
