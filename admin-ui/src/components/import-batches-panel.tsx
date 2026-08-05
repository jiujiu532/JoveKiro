/**
 * 导入批次面板（P2）：列表 / 质量摘要 / 筛选 / 本批账号 / 整批处置入口。
 * 不实现 ML 健康分或全量高频 pin 测。
 */
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  Boxes, RefreshCw, Search, AlertTriangle, Trash2, Power, ArchiveRestore,
  ChevronRight, Package,
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  useImportBatches,
  useImportBatch,
  useDisposeImportBatch,
} from '@/hooks/use-governance'
import { useConfirm } from '@/components/ui/confirm-dialog'
import { extractErrorMessage } from '@/lib/utils'
import {
  batchQualitySummary,
  batchStatusLabel,
  formatDateTime,
  formatRelative,
  isGovernanceApiUnavailable,
  lifecycleLabel,
} from '@/lib/governance-utils'
import type {
  BatchDisposeAction,
  ImportBatchItem,
} from '@/types/governance'

export function ImportBatchesPanel() {
  const { data, isLoading, isFetching, error, refetch } = useImportBatches()
  const [filter, setFilter] = useState('')
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null)

  const unavailable = error != null && isGovernanceApiUnavailable(error)
  const otherError = error != null && !unavailable

  const batches = data?.batches ?? []
  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return batches
    return batches.filter((b) => {
      const hay = [
        b.batchId,
        b.label ?? '',
        b.status ?? '',
        String(b.successCount),
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [batches, filter])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold flex items-center gap-2">
            <Boxes className="h-4 w-4" />
            导入批次
          </h3>
          <p className="text-sm text-muted-foreground mt-1">
            按 batchId 查看质量计数与本批账号；支持整批禁用 / 删除 / 恢复入口。不做健康评分或全量 pin 测。
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={isFetching}
          onClick={() => refetch()}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          刷新
        </Button>
      </div>

      <div className="relative max-w-sm">
        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="h-8 pl-8 text-sm"
          placeholder="筛选 batchId / 标签 / 状态"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>

      {unavailable && (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground space-y-2">
            <AlertTriangle className="h-7 w-7 mx-auto text-amber-500" />
            <p className="font-medium text-foreground">批次 API 尚未就绪</p>
            <p>
              后端未提供 <code className="text-xs">GET /api/admin/credentials/import-batches</code>。
              部署 P2 后端后，导入 summary 的 batchId 会出现在此。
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
            <Package className="h-8 w-8 mx-auto opacity-40" />
            <p>
              {batches.length === 0
                ? '暂无导入批次记录。批量导入成功后会生成 batchId。'
                : '没有匹配当前筛选的批次。'}
            </p>
          </CardContent>
        </Card>
      )}

      {!error && !isLoading && filtered.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            共 {data?.total ?? batches.length} 批
            {filter.trim() ? `，当前显示 ${filtered.length}` : ''}
          </p>
          <div className="space-y-2">
            {filtered.map((b) => (
              <BatchRow
                key={b.batchId}
                batch={b}
                onOpen={() => setSelectedBatchId(b.batchId)}
              />
            ))}
          </div>
        </div>
      )}

      <BatchDetailDialog
        batchId={selectedBatchId}
        onClose={() => setSelectedBatchId(null)}
      />
    </div>
  )
}

function BatchRow({
  batch,
  onOpen,
}: {
  batch: ImportBatchItem
  onOpen: () => void
}) {
  const failHeavy = batch.failedCount > 0 || batch.rolledBackCount > 0
  return (
    <Card className="hover:border-border transition-colors">
      <CardContent className="p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-sm truncate">
                {batch.label || shortBatchId(batch.batchId)}
              </span>
              <Badge variant={failHeavy ? 'warning' : 'secondary'}>
                {batchStatusLabel(batch.status)}
              </Badge>
            </div>
            <p className="text-[11px] text-muted-foreground font-mono truncate">
              {batch.batchId}
            </p>
            <p className="text-xs text-muted-foreground">
              {batchQualitySummary(batch)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {formatRelative(batch.createdAt)} · {formatDateTime(batch.createdAt)}
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs tabular-nums">
            <Stat label="成功" value={batch.successCount} tone="ok" />
            <Stat label="重复" value={batch.duplicateCount} />
            <Stat label="失败" value={batch.failedCount} tone={batch.failedCount ? 'bad' : undefined} />
            <Stat label="回滚" value={batch.rolledBackCount} tone={batch.rolledBackCount ? 'bad' : undefined} />
          </div>
          <Button size="sm" variant="outline" className="h-8" onClick={onOpen}>
            查看
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string
  value: number
  tone?: 'ok' | 'bad'
}) {
  return (
    <div className="text-center min-w-[2.5rem]">
      <div
        className={
          tone === 'ok'
            ? 'font-semibold text-emerald-600 dark:text-emerald-400'
            : tone === 'bad'
              ? 'font-semibold text-destructive'
              : 'font-semibold'
        }
      >
        {value}
      </div>
      <div className="text-[10px] text-muted-foreground">{label}</div>
    </div>
  )
}

function BatchDetailDialog({
  batchId,
  onClose,
}: {
  batchId: string | null
  onClose: () => void
}) {
  const { data, isLoading, error } = useImportBatch(batchId)
  const disposeMut = useDisposeImportBatch()
  const confirm = useConfirm()

  const handleDispose = async (action: BatchDisposeAction) => {
    if (!batchId || !data) return
    const listed = data.credentials.length
    const count = listed > 0 ? listed : data.batch.successCount
    const labels: Record<BatchDisposeAction, { title: string; desc: string; confirmText: string; destructive?: boolean }> = {
      disable: {
        title: `整批禁用（约 ${count} 个）？`,
        desc: `批次 ${batchId}：将账号标记为禁用（Manual 语义由后端决定）。可稍后恢复，不会硬删。`,
        confirmText: '确认禁用',
      },
      delete: {
        title: `整批硬删除（约 ${count} 个）？`,
        desc: `批次 ${batchId}：立即从池中移除，无法撤销。建议优先「整批禁用」或进回收站后再 purge。`,
        confirmText: '确认硬删除',
        destructive: true,
      },
      restore: {
        title: `整批恢复（约 ${count} 个）？`,
        desc: `批次 ${batchId}：尝试将本批账号从隔离/禁用中恢复为可调度（仍受现有 disabled 规则约束）。`,
        confirmText: '确认恢复',
      },
      purge: {
        title: `整批永久 purge（约 ${count} 个）？`,
        desc: `批次 ${batchId}：仅应对已在回收站/隔离区的账号执行硬删除，无法撤销。`,
        confirmText: '确认 purge',
        destructive: true,
      },
    }
    const meta = labels[action]
    const ok = await confirm({
      title: meta.title,
      description: meta.desc,
      confirmText: meta.confirmText,
      destructive: meta.destructive,
    })
    if (!ok) return
    try {
      const res = await disposeMut.mutateAsync({
        batchId,
        req: { action },
      })
      toast.success(
        res.message ||
          `处置完成：成功 ${res.acted}${res.failed ? `，失败 ${res.failed}` : ''}`,
      )
      if (res.errors?.length) {
        toast.error(
          `部分失败：${res.errors
            .slice(0, 3)
            .map((e) => `#${e.id} ${e.error}`)
            .join('；')}`,
        )
      }
    } catch (e) {
      toast.error('整批处置失败：' + extractErrorMessage(e))
    }
  }

  return (
    <Dialog open={!!batchId} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>批次详情</DialogTitle>
          <DialogDescription className="font-mono text-[11px] break-all">
            {batchId}
          </DialogDescription>
        </DialogHeader>

        {isLoading && (
          <p className="text-sm text-muted-foreground py-6 text-center">加载中…</p>
        )}

        {error && (
          <div className="text-sm text-center py-4 space-y-2">
            {isGovernanceApiUnavailable(error) ? (
              <>
                <AlertTriangle className="h-6 w-6 mx-auto text-amber-500" />
                <p className="text-muted-foreground">
                  批次详情 API 未就绪或该 batch 不存在。
                </p>
              </>
            ) : (
              <p className="text-destructive">{extractErrorMessage(error)}</p>
            )}
          </div>
        )}

        {data && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2 text-xs">
              <Badge variant="secondary">{batchStatusLabel(data.batch.status)}</Badge>
              {data.batch.label && <Badge variant="outline">{data.batch.label}</Badge>}
              <span className="text-muted-foreground">
                {formatDateTime(data.batch.createdAt)}
              </span>
            </div>
            <p className="text-sm">{batchQualitySummary(data.batch)}</p>

            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs"
                disabled={disposeMut.isPending}
                onClick={() => handleDispose('disable')}
              >
                <Power className="h-3.5 w-3.5" />
                整批禁用
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs"
                disabled={disposeMut.isPending}
                onClick={() => handleDispose('restore')}
              >
                <ArchiveRestore className="h-3.5 w-3.5" />
                整批恢复
              </Button>
              <Button
                size="sm"
                variant="destructive"
                className="h-8 text-xs"
                disabled={disposeMut.isPending}
                onClick={() => handleDispose('delete')}
              >
                <Trash2 className="h-3.5 w-3.5" />
                整批删除
              </Button>
              <Button
                size="sm"
                variant="destructive"
                className="h-8 text-xs"
                disabled={disposeMut.isPending}
                onClick={() => handleDispose('purge')}
              >
                整批 purge
              </Button>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">
                本批账号（{data.credentials.length}）
              </p>
              {data.credentials.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  后端未返回凭据列表（可能仅有计数摘要）。
                </p>
              ) : (
                <ul className="max-h-56 overflow-auto rounded-md border border-border/60 divide-y divide-border/50">
                  {data.credentials.map((c) => (
                    <li
                      key={c.id}
                      className="flex flex-wrap items-center gap-2 px-2.5 py-1.5 text-xs"
                    >
                      <span className="font-medium">#{c.id}</span>
                      <span className="truncate text-muted-foreground">
                        {c.email || '（无邮箱）'}
                      </span>
                      {c.disabled && <Badge variant="warning">禁用</Badge>}
                      {c.lifecycle && c.lifecycle !== 'active' && (
                        <Badge variant="outline">{lifecycleLabel(c.lifecycle)}</Badge>
                      )}
                      {c.disabledReason && (
                        <span className="text-muted-foreground truncate max-w-[12rem]">
                          {c.disabledReason}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            关闭
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function shortBatchId(id: string): string {
  if (id.length <= 12) return id
  return `${id.slice(0, 8)}…${id.slice(-4)}`
}
