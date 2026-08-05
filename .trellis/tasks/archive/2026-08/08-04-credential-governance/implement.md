# 账号治理 P0-P2 实施计划

## 实施原则

- 先实现后端统一契约，再让前端消费；P0/P1/P2 可由隔离 worktree agent 并行开发，主会话负责 cherry-pick/冲突整合。
- 不在并行 agent 之间共享同一工作树；每个 agent 不提交 commit，由主会话整合和提交。
- 产品行为必须保持安全默认：P0 手动确认，P1 默认关闭/dry-run，P2 限并发。

## 阶段 0：规划与公共契约

- [x] 完成 PRD、设计和研究证据。
- [x] 固化回收站 7 天、P0 手动硬删、Suspended 分类和安全阀决策。
- [x] 配置 implement/check manifests。
- [ ] `task.py start` 激活任务。

## 阶段 1：并行实现

### Agent A — Rust backend governance

负责 `src/`，不改前端：

1. 新增统一 `ProbeDisposition`/`ProbeReasonCode` 与分类函数，接入 pin test 返回 DTO。
2. 扩展 credentials/entry 生命周期字段、快照、旧数据默认迁移、available 过滤。
3. 增加 quarantine/restore/purge 和 P0 所需的安全管理 API；保持现有 delete 行为兼容，补齐错误映射和测试。
4. 增加 `CredentialHygieneConfig`、Admin 读写、手动 run、后台 tick、dry-run/上限/最低可用数/Manual 保护/审计。
5. 扩展 batch import `batch_id`、summary 和凭据记录；实现最小批次查询/聚合 API。
6. 添加 Rust 单测，覆盖分类矩阵、旧 JSON 读取、状态迁移、恢复/过期 purge、安全阀、批次统计、并发写盘。

### Agent B — Admin UI P0

只改 P0 相关 `admin-ui/` 文件：

1. 扩展 test response 类型与结果行，显示 disposition/reason。
2. 在现有 dialog 增加结果多选、默认勾选永久候选、批量删除/禁用、数量/原因确认、部分失败。
3. 处置后 invalidate `['credentials']`，同步结果行和列表状态。
4. 不对环境错误、未知、429 默认预选；兼容后端缺少新字段。
5. 添加前端可执行的组件/类型测试或至少构建验证。

### Agent C — Admin UI P1/P2

负责新增页面/模块，尽量不改 P0 dialog：

1. 回收站 Tab/筛选、恢复、到期提示、明确 purge。
2. hygiene 配置/手动 dry-run 页面，展示安全阀与执行结果。
3. 导入批次类型/API、批次列表、质量摘要、批次过滤和整批处置入口。
4. 通过 React Query 正确 invalidate credentials/trash/batches；不在前端伪造生命周期。
5. 组件可用后再由主会话接入 dashboard/topbar，避免和 P0 agent 大范围冲突。

## 阶段 2：整合

1. 检查三个 worktree diff，只挑任务相关文件 cherry-pick/手动合并。
2. 先合并 Agent A 的后端 DTO/API，再适配 B/C 前端类型和路由。
3. 处理 shared `types/api.ts`、`api/credentials.ts`、`hooks/use-credentials.ts`、`dashboard.tsx` 冲突。
4. 对所有自动动作做静态审计：Manual 不删、环境错误不删、dry-run 不改状态、最低可用数生效。
5. 确认旧 config/credentials JSON 无新字段仍可加载。

## 阶段 3：验证

### Rust

- `cargo test`（若主机没有 cargo，记录并依赖 CI）
- `cargo build --release --locked`
- 重点测试：分类、Suspended 不自愈、delete/restore/purge、hygiene 安全阀、batch summary、旧 JSON。

### Frontend

```bash
cd admin-ui
bun install
bun run build
```

人工验收：

1. 选择多个账号测试响应；Suspended 行默认进入删除候选。
2. 代理/timeout/429 行不被默认选中，不可一键误删。
3. 确认删除后结果页与凭据列表同步减少。
4. 进入回收站可恢复；保留期内不可被普通列表调度。
5. dry-run 只出报告；关闭 hygiene 后不再执行。
6. 导入一批账号可看到 batchId、质量计数并筛选整批。

### 规范与提交

- 运行 `git diff --check`。
- 调用 `trellis-check` agent 做全范围检查和必要修复。
- 根据新契约更新 `.trellis/spec/backend`、`.trellis/spec/frontend`（Phase 3.3）。
- 只提交本任务相关文件，完成后本地 commit，不 push。

## 风险与回滚点

| 风险 | 处理 |
|---|---|
| 三 agent 修改 shared DTO/React 文件冲突 | 先后端、后 P0、再 P1/P2，主会话手动整合 |
| 生命周期字段与 disabled 双写漂移 | 统一 manager API；测试 active/trash/restore 不变量 |
| hygiene 自动误删 | 默认 off/dry-run + max actions + min available + Manual 保护 |
| 批量测试触发上游风控 | 有界并发、复用已有 pin 测、P2 不默认全量高频 |
| 旧数据无法读取 | 所有新增字段 serde default，加入旧 JSON fixture 测试 |
| 编译/CI 平台差异 | 本地可用检查优先；Cargo 缺失则以 GitHub CI 验证，不使用 Docker |
