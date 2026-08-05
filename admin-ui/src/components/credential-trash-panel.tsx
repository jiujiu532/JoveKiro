/**
 * 回收站面板：展示 quarantine/trash 列表，支持 restore 与明确 purge。
 * 不伪造后端状态；API 404 时展示「后端未就绪」。
 */
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  ArchiveRestore, Trash2, RefreshCw, Search, Clock, AlertTriangle,
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import {
  useTrashCredentials,
  useRestoreCredential,
  usePurgeCredential,
  useCredentialHygieneConfig,
} from '@/hooks/use-governance'
import { useConfirm } from '@/components/ui/confirm-dialog'
import { extractErrorMessage } from '@/lib/utils'
import {
  computeRetentionWindow,
  formatDateTime,
  formatRelative,
  isGovernanceApiUnavailable,
  lifecycleLabel,
} from '@/lib/governance-utils'
import { DEFAULT_CREDENTIAL_HYGIENE_CONFIG } from '@/types/governance'
import type { TrashCredentialItem } from '@/types/governance'

export function CredentialTrashPanel() {
  const { data, isLoading, isFetching, error, refetch } = useTrashCredentials()
  const { data: hygieneCfg } = useCredentialHygieneConfig()
  const restoreMut = useRestoreCredential()
  const purgeMut = usePurgeCredential()
  const confirm = useConfirm()
  const [filter, setFilter] = useState('')

  const retentionDays =
    hygieneCfg?.retentionDays ?? DEFAULT_CREDENTIAL_HYGIENE_CONFIG.retentionDays

  const items = data?.credentials ?? []
  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return items
    return items.filter((it) => {
      const hay = [
        String(it.id),
        it.email ?? '',
        it.quarantineReason ?? '',
        it.disabledReason ?? '',
        it.importBatchId ?? '',
        it.sourceChannel ?? '',
        ...(it.groups ?? []),
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [items, filter])

  const unavailable = error != null && isGovernanceApiUnavailable(error)
  const otherError = error != null && !unavailable

  const handleRestore = async (item: TrashCredentialItem) => {
    const label = item.email || `#${item.id}`
    const ok = await confirm({
      title: `恢复账号 ${label}？`,
      description: '恢复后将清除隔离/回收站状态，账号重新进入调度池（仍受 disabled 等现有规则约束）。',
      confirmText: '恢复',
    })
    if (!ok) return
    try {
      await restoreMut.mutateAsync(item.id)
      toast.success(`已恢复 ${label}`)
    } catch (e) {
      toast.error('恢复失败：' + extractErrorMessage(e))
    }
  }

  const handlePurge = async (item: TrashCredentialItem) => {
    const label = item.email || `#${item.id}`
    const retention = computeRetentionWindow(item, retentionDays)
    const ok = await confirm({
      title: `永久 purge ${label}？`,
      description:
        `此操作将硬删除凭据 #${item.id}，无法撤销。` +
        (retention.expired
          ? '该账号保留期已到期。'
          : `保留窗口：${retention.label}（未到期也可人工 purge，请确认非误操作）。`) +
        ' 敏感 token 不会进入审计或前端错误文案。',
      confirmText: '永久 purge',
      destructive: true,
    })
    if (!ok) return
    try {
      await purgeMut.mutateAsync(item.id)
      toast.success(`已永久 purge ${label}`)
    } catch (e) {
      toast.error('purge 失败：' + extractErrorMessage(e))
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold flex items-center gap-2">
            <Trash2 className="h-4 w-4" />
            回收站 / 隔离区
          </h3>
          <p className="text-sm text-muted-foreground mt-1">
            自动卫生默认先隔离；保留约 {retentionDays} 天，到期或人工确认后才硬删除。Manual 禁用账号不会被自动清理。
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => refetch()}
          disabled={isFetching}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          刷新
        </Button>
      </div>

      <div className="relative max-w-sm">
        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="h-8 pl-8 text-sm"
          placeholder="筛选邮箱 / ID / 原因 / 批次"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>

      {unavailable && (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground space-y-2">
            <AlertTriangle className="h-7 w-7 mx-auto text-amber-500" />
            <p className="font-medium text-foreground">回收站 API 尚未就绪</p>
            <p>
              后端未提供 <code className="text-xs">GET /api/admin/credentials/trash</code>
              （常见 404）。请先部署 P1 后端，勿在前端伪造列表。
            </p>
          </CardContent>
        </Card>
      )}

      {otherError && (
        <Card>
          <CardContent className="py-6 text-center text-sm text-destructive">
            加载失败：{extractErrorMessage(error)}
          </CardContent>
        </Card>
      )}

      {!error && isLoading && (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            加载中…
          </CardContent>
        </Card>
      )}

      {!error && !isLoading && filtered.length === 0 && (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground space-y-2">
            <Trash2 className="h-8 w-8 mx-auto opacity-40" />
            <p>
              {items.length === 0
                ? '回收站为空。自动隔离或手动移入后会出现在这里。'
                : '没有匹配当前筛选的账号。'}
            </p>
          </CardContent>
        </Card>
      )}

      {!error && !isLoading && filtered.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            共 {data?.total ?? items.length} 条
            {filter.trim() ? `，当前显示 ${filtered.length}` : ''}
          </p>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((item) => (
              <TrashCard
                key={item.id}
                item={item}
                retentionDays={retentionDays}
                busy={restoreMut.isPending || purgeMut.isPending}
                onRestore={() => handleRestore(item)}
                onPurge={() => handlePurge(item)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function TrashCard({
  item,
  retentionDays,
  busy,
  onRestore,
  onPurge,
}: {
  item: TrashCredentialItem
  retentionDays: number
  busy: boolean
  onRestore: () => void
  onPurge: () => void
}) {
  const retention = computeRetentionWindow(item, retentionDays)
  const reason = item.quarantineReason || item.disabledReason

  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="font-medium truncate">
              {item.email || `凭据 #${item.id}`}
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              ID {item.id}
              {item.authMethod ? ` · ${item.authMethod}` : ''}
            </p>
          </div>
          <Badge
            variant={item.lifecycle === 'trash' ? 'destructive' : 'warning'}
          >
            {lifecycleLabel(item.lifecycle)}
          </Badge>
        </div>

        {reason && (
          <p className="text-xs text-muted-foreground line-clamp-2" title={reason}>
            原因：{reason}
          </p>
        )}

        <div className="space-y-1 text-[11px] text-muted-foreground">
          <div className="flex items-center gap-1.5">
            <Clock className="h-3 w-3 shrink-0" />
            <span>
              进入 {formatRelative(item.quarantinedAt)}
              {item.quarantinedAt ? `（${formatDateTime(item.quarantinedAt)}）` : ''}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className={retention.expired ? 'text-destructive font-medium' : ''}>
              {retention.label}
            </span>
            {item.purgeAfter && (
              <span className="truncate">到期 {formatDateTime(item.purgeAfter)}</span>
            )}
          </div>
          {retention.progressPct != null && (
            <div className="h-1 rounded-full bg-secondary overflow-hidden">
              <div
                className={`h-full transition-all ${
                  retention.expired
                    ? 'bg-destructive'
                    : retention.progressPct < 30
                      ? 'bg-amber-500'
                      : 'bg-emerald-500'
                }`}
                style={{ width: `${retention.progressPct}%` }}
              />
            </div>
          )}
        </div>

        {(item.groups?.length || item.importBatchId || item.sourceChannel) && (
          <div className="flex flex-wrap gap-1">
            {item.importBatchId && (
              <Badge variant="outline" className="text-[10px] max-w-full truncate">
                {item.importBatchId.length > 8
                  ? `${item.importBatchId.slice(0, 8)}…`
                  : item.importBatchId}
              </Badge>
            )}
            {item.sourceChannel && (
              <Badge variant="secondary" className="text-[10px]">
                {item.sourceChannel}
              </Badge>
            )}
            {(item.groups ?? []).map((g) => (
              <Badge key={g} variant="secondary" className="text-[10px]">
                {g}
              </Badge>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2 pt-1">
          <Button
            size="sm"
            variant="outline"
            className="h-7 flex-1 text-xs"
            disabled={busy}
            onClick={onRestore}
          >
            <ArchiveRestore className="h-3.5 w-3.5" />
            恢复
          </Button>
          <Button
            size="sm"
            variant="destructive"
            className="h-7 flex-1 text-xs"
            disabled={busy}
            onClick={onPurge}
          >
            <Trash2 className="h-3.5 w-3.5" />
            永久 purge
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
