/**
 * 账号治理接线状态（仅文档注释模块，不在运行时加载）。
 *
 * 已完成：
 * - App.tsx hash tab `governance` → CredentialGovernancePage
 * - topbar-tools handleRefresh invalidate：
 *   credentials-trash / credentialHygieneConfig / import-batches
 * - types/api.ts：CredentialStatusItem 生命周期字段 + pin test disposition
 * - types/governance.ts / api/governance.ts / hooks/use-governance.ts
 * - 回收站 / 卫生 / 导入批次面板
 *
 * 后端路径契约（camelCase）：
 * - GET|PUT  /api/admin/config/credential-hygiene
 * - GET      /api/admin/credentials/trash
 * - POST     /api/admin/credentials/{id}/restore
 * - DELETE   /api/admin/credentials/{id}/purge
 * - POST     /api/admin/credentials/hygiene/run
 * - GET      /api/admin/credentials/import-batches
 * - GET      /api/admin/credentials/import-batches/{batchId}
 * - POST     /api/admin/credentials/import-batches/{batchId}/dispose
 *
 * 注意：
 * - HygieneRunReport 使用 credentialId/label/quarantined/purged，无 acted 字段
 * - 真实执行后需 invalidate credentials + trash + batches
 * - 危险动作文案须区分 dry-run / 硬删除 / purge / Manual 保护
 */

export {}
