/**
 * 治理 UI 纯展示工具：剩余保留窗口、时间格式、错误是否为后端未部署。
 * 不写业务状态，不伪造后端字段。
 */
import type {
  CredentialLifecycle,
  HygieneStoppedReason,
  ImportBatchItem,
  ImportBatchStatus,
  TrashCredentialItem,
} from '@/types/governance'

/** 判断 axios 错误是否为后端路由未就绪（404 / 网络不可达） */
export function isGovernanceApiUnavailable(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const ax = error as {
    response?: { status?: number }
    code?: string
    message?: string
  }
  const status = ax.response?.status
  if (status === 404 || status === 501 || status === 503) return true
  // 开发代理连不上后端时
  if (ax.code === 'ERR_NETWORK') return true
  return false
}

export function formatDateTime(ts?: string | null): string {
  if (!ts) return '—'
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ts
  return d.toLocaleString()
}

export function formatRelative(ts?: string | null): string {
  if (!ts) return '—'
  const t = new Date(ts).getTime()
  if (Number.isNaN(t)) return ts
  const diff = Date.now() - t
  if (diff < 0) {
    const ahead = -diff
    if (ahead < 60_000) return '即将'
    if (ahead < 3600_000) return `${Math.ceil(ahead / 60_000)} 分钟后`
    if (ahead < 86400_000) return `${Math.ceil(ahead / 3600_000)} 小时后`
    return `${Math.ceil(ahead / 86400_000)} 天后`
  }
  if (diff < 60_000) return '刚刚'
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86400_000) return `${Math.floor(diff / 3600_000)} 小时前`
  return `${Math.floor(diff / 86400_000)} 天前`
}

export interface RetentionWindow {
  /** 剩余毫秒；null 表示未知 */
  remainingMs: number | null
  /** 是否已过期（可 purge） */
  expired: boolean
  /** 人类可读：如「还剩 5 天」/「已到期」 */
  label: string
  /** 0–100 进度（越接近 0 越危险）；null 未知 */
  progressPct: number | null
}

/**
 * 计算回收站保留窗口。
 * 优先用 purgeAfter；若无则用 quarantinedAt + retentionDays。
 */
export function computeRetentionWindow(
  item: Pick<TrashCredentialItem, 'purgeAfter' | 'quarantinedAt'>,
  retentionDays = 7,
): RetentionWindow {
  let purgeAt: number | null = null
  if (item.purgeAfter) {
    const t = new Date(item.purgeAfter).getTime()
    if (!Number.isNaN(t)) purgeAt = t
  }
  if (purgeAt === null && item.quarantinedAt) {
    const start = new Date(item.quarantinedAt).getTime()
    if (!Number.isNaN(start)) {
      purgeAt = start + retentionDays * 86400_000
    }
  }
  if (purgeAt === null) {
    return {
      remainingMs: null,
      expired: false,
      label: '保留窗口未知',
      progressPct: null,
    }
  }

  const remainingMs = purgeAt - Date.now()
  const totalMs = retentionDays * 86400_000
  if (remainingMs <= 0) {
    return {
      remainingMs: 0,
      expired: true,
      label: '已到期，可硬删除',
      progressPct: 0,
    }
  }

  const days = remainingMs / 86400_000
  let label: string
  if (days >= 1) {
    label = `还剩 ${Math.ceil(days)} 天`
  } else {
    const hours = remainingMs / 3600_000
    label = hours >= 1 ? `还剩 ${Math.ceil(hours)} 小时` : '不足 1 小时'
  }

  const progressPct = Math.max(
    0,
    Math.min(100, Math.round((remainingMs / totalMs) * 100)),
  )

  return { remainingMs, expired: false, label, progressPct }
}

export function lifecycleLabel(lifecycle?: CredentialLifecycle | string): string {
  switch (lifecycle) {
    case 'active':
      return '活跃'
    case 'quarantine':
      return '隔离中'
    case 'trash':
      return '回收站'
    default:
      return lifecycle || '未知'
  }
}

export function hygieneStoppedLabel(reason?: HygieneStoppedReason): string {
  switch (reason) {
    case 'disabled':
      return '卫生任务已关闭，未执行'
    case 'max_actions':
      return '已达单轮动作上限，提前停止'
    case 'min_available':
      return '可用账号低于安全阀，已停止隔离/清理'
    case 'none':
    case undefined:
      return ''
    default:
      return String(reason)
  }
}

/** 兼容后端 HygieneActionRecord.credentialId 与早期 id 字段 */
export function hygieneActionCredentialId(item: {
  credentialId?: number
  id?: number
}): number | undefined {
  return item.credentialId ?? item.id
}

/** 兼容后端 label 与早期 email 字段 */
export function hygieneActionLabel(item: {
  label?: string
  email?: string
  credentialId?: number
  id?: number
}): string {
  if (item.label?.trim()) return item.label.trim()
  if (item.email?.trim()) return item.email.trim()
  const id = hygieneActionCredentialId(item)
  return id != null ? `#${id}` : '—'
}

/** acted 缺省时用 quarantined + purged 求和（后端 HygieneRunReport 无 acted 字段） */
export function hygieneActedCount(result: {
  acted?: number
  quarantined?: number
  purged?: number
}): number {
  if (typeof result.acted === 'number') return result.acted
  return (result.quarantined ?? 0) + (result.purged ?? 0)
}

export function batchStatusLabel(status?: ImportBatchStatus): string {
  switch (status) {
    case 'completed':
      return '完成'
    case 'partial':
      return '部分成功'
    case 'failed':
      return '失败'
    case 'rolling_back':
      return '回滚中'
    default:
      return status || '未知'
  }
}

/** 批次质量摘要文案 */
export function batchQualitySummary(b: ImportBatchItem): string {
  const parts = [
    `成功 ${b.successCount}`,
    `重复 ${b.duplicateCount}`,
    `失败 ${b.failedCount}`,
    `回滚 ${b.rolledBackCount}`,
  ]
  return parts.join(' · ')
}

export function formatIntervalSecs(secs: number): string {
  if (secs < 60) return `${secs} 秒`
  if (secs < 3600) return `${Math.round(secs / 60)} 分钟`
  if (secs < 86400) return `${Math.round(secs / 3600)} 小时`
  return `${Math.round(secs / 86400)} 天`
}
