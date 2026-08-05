# 设计：账号治理安全热修

## 边界与不变量

本热修不改变路由、请求/响应 DTO 或凭据 JSON schema。行为由现有 manager/service 分层承载：`MultiTokenManager` 维护 disabled reason 与 lifecycle；`AdminService` 解释批次处置；前端只决定用户确认后的明确请求和主列表可删除集合；`ImportBatchManager` 仅增强同进程持久化可靠性。

核心不变量：

1. 只有 `restore_credential` 能使 recycle lifecycle 回到 active；只有 active+Manual-disabled 批次成员可以经 `set_disabled(false)` 启用。
2. 系统 failure reason 是 hygiene 分类依据，不得被重复“手动禁用”覆盖。
3. 破坏性 hygiene 请求的 `dryRun` 必须与用户确认的值相同。
4. 普通主列表清理不跨越 recycle 保留窗口。
5. import batch 内存快照与磁盘持久化在单进程内按写入序列一致；写失败不主动制造文件不存在窗口。

## 后端设计

### M1 + C1 生命周期路径

`MultiTokenManager::set_disabled` 在 disable 分支读取变更前 `entry.disabled` 和 `entry.disabled_reason`：若条目已 disabled 且 reason 是非 Manual 系统枚举，则只保持状态；否则写 Manual。enable 分支、`clear_self_heal_streak` 和 lifecycle 检查保持原样。

`AdminService::dispose_import_batch` 建立 batch 元数据快照时带上 `disabled_reason`。restore action 的分支顺序：

1. lifecycle 非 active：`restore_credential(id)`；
2. active + disabled + Manual：`set_disabled(id, false)`；
3. active + disabled + 其它 reason：返回 `InvalidCredential`，由现有 per-item `BatchDisposeErrorItem` 收集；
4. active + enabled：保持现有错误/无动作语义，避免制造新恢复路径。

这样不会改 handler / DTO；调用方继续从成功/失败计数和 errors 显示结果。

### M2 持久化路径

`ImportBatchManager` 增加不与 `batches` 混用的 `persist_lock`。`start_batch` / `finalize_batch` 继续短持 `batches` 更新内存，随后 `persist` 先取得 `persist_lock` **再**取得最新 batches snapshot，保证任何较早调用不会将早期快照写回磁盘。

写入使用同目录唯一 tmp（进程 id 加递增序列或等效唯一 token）。替换策略：

1. 写完并关闭 tmp；
2. 尝试直接 rename（POSIX 原子快路径）；
3. 已存在时将旧目标移到唯一 `.bak`，再将 tmp 移为 target；
4. 第二步失败时尝试将 `.bak` 回滚为 target；
5. 成功后 best-effort 删除 backup；所有失败路径 best-effort 删除 tmp。

不引用平台 API / 新 crate。跨进程写入不在本轮保证范围。

## 前端设计

### C2 dry-run

`CredentialHygienePanel.handleRun` 计算一次 `effectiveDryRun = forceDryRun || draft.dryRun`。确认框、按钮语义和 `mutateAsync({ dryRun: effectiveDryRun })` 使用同一值。强制 dry-run 与按配置执行都因此发明确 body；现有后端覆盖逻辑无需修改。

### C3 clear-all

在 dashboard 内建立小型本地谓词：disabled 且 `(lifecycle ?? 'active') === 'active'`。计数与 `handleClearAll` 复用它，防止确认数量和实际请求集合漂移。只跳过 recycle/unknown 条目，仍复用现有 `useConfirm` 和 `deleteCredential`；不将 clear-all 偷换为 purge。

## 兼容性与回滚

- 所有 API 和 JSON 字段保持原样；旧后端未给 lifecycle 的前端数据视为 active。
- 持久化保留 JSON 数组文件格式，失败回滚优先保留旧文件。
- 单个本地 commit 可完整回退；不涉及数据迁移。
