/**
 * 账号治理（P1/P2）前端契约。
 *
 * 与后端 Admin DTO 对齐（serde camelCase）：
 * - 回收站 / quarantine 生命周期
 * - 自动卫生配置与手动 run
 * - 导入批次聚合
 *
 * 独立于 types/api.ts，降低与 P0 并行改动冲突；
 * 后端未部署时接口会 404，UI 需清晰降级。
 */

// ============ 生命周期 ============

/** 账号生命周期：active 可调度；quarantine/trash 不可调度；purged 不落盘 */
export type CredentialLifecycle = 'active' | 'quarantine' | 'trash'

// ============ 回收站 ============

/** 回收站 / 隔离区条目（不含 token / secret） */
export interface TrashCredentialItem {
  id: number
  email?: string
  lifecycle: CredentialLifecycle
  disabled?: boolean
  disabledReason?: string
  quarantineReason?: string
  /** 进入 quarantine/trash 的时间（RFC3339 或可解析字符串） */
  quarantinedAt?: string
  /** 到期硬删时间 */
  purgeAfter?: string
  groups?: string[]
  sourceChannel?: string
  importBatchId?: string
  maskedApiKey?: string
  authMethod?: string | null
  provider?: string | null
}

export interface TrashCredentialsResponse {
  total: number
  credentials: TrashCredentialItem[]
}

export interface RestoreCredentialResponse {
  success: boolean
  message: string
}

export interface PurgeCredentialResponse {
  success: boolean
  message: string
}

// ============ 自动卫生配置 ============

/**
 * 凭据自动卫生配置。
 * 安全默认：enabled=false、dryRun=true、保留 7 天、单轮上限 50、最低可用 1。
 */
export interface CredentialHygieneConfig {
  enabled: boolean
  dryRun: boolean
  intervalSecs: number
  retentionDays: number
  maxActionsPerRun: number
  minAvailable: number
  autoQuarantineSuspended: boolean
  autoQuarantineInvalidRefreshToken: boolean
}

export type CredentialHygieneConfigPatch = Partial<CredentialHygieneConfig>

/** 前端展示用的安全默认值（后端缺省 / 未部署时参考） */
export const DEFAULT_CREDENTIAL_HYGIENE_CONFIG: CredentialHygieneConfig = {
  enabled: false,
  dryRun: true,
  intervalSecs: 3600,
  retentionDays: 7,
  maxActionsPerRun: 50,
  minAvailable: 1,
  autoQuarantineSuspended: true,
  autoQuarantineInvalidRefreshToken: false,
}

// ============ 卫生任务执行 ============

export interface HygieneRunRequest {
  /** 不传则使用服务端当前配置的 dryRun */
  dryRun?: boolean
}

export type HygieneActionKind = 'quarantine' | 'purge' | 'skip' | 'restore'

export interface HygieneActionItem {
  /** 后端当前字段：credentialId */
  credentialId?: number
  /** 兼容早期契约 / 部分聚合响应 */
  id?: number
  /** 后端当前字段：脱敏展示标签（email 或 #id） */
  label?: string
  /** 兼容早期契约 */
  email?: string
  action: HygieneActionKind | string
  reasonCode?: string
  /** 后端当前审计记录未必返回 reasonLabel */
  reasonLabel?: string
  dryRun: boolean
  success?: boolean
  error?: string
  at?: string
}

export type HygieneStoppedReason =
  | 'disabled'
  | 'max_actions'
  | 'min_available'
  | 'none'
  | string

export interface HygieneRunResponse {
  dryRun: boolean
  enabled?: boolean
  scanned: number
  /** 兼容后端细分计数；acted 缺省时由前端按两者求和 */
  acted?: number
  quarantined?: number
  purged?: number
  skipped: number
  stoppedReason?: HygieneStoppedReason
  actions: HygieneActionItem[]
}

// ============ 导入批次（P2） ============

export type ImportBatchStatus =
  | 'completed'
  | 'partial'
  | 'failed'
  | 'rolling_back'
  | string

export interface ImportBatchItem {
  batchId: string
  label?: string
  createdAt: string
  status?: ImportBatchStatus
  successCount: number
  duplicateCount: number
  failedCount: number
  rolledBackCount: number
  /** 请求总数（可选，部分后端仅给分项） */
  totalCount?: number
}

export interface ImportBatchesResponse {
  total: number
  batches: ImportBatchItem[]
}

export interface ImportBatchCredentialItem {
  id: number
  email?: string
  disabled?: boolean
  disabledReason?: string
  lifecycle?: CredentialLifecycle
  groups?: string[]
  sourceChannel?: string
}

export interface ImportBatchDetailResponse {
  batch: ImportBatchItem
  credentials: ImportBatchCredentialItem[]
}

/** 整批处置动作（入口；具体执行由后端实现） */
export type BatchDisposeAction = 'delete' | 'disable' | 'restore' | 'purge'

export interface BatchDisposeRequest {
  action: BatchDisposeAction
  /** 省略则处置整批；传入则仅处置子集 */
  ids?: number[]
}

export interface BatchDisposeResponse {
  success: boolean
  message: string
  acted: number
  failed: number
  errors?: Array<{ id: number; error: string }>
}
