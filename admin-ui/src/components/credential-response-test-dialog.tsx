import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Activity, CheckCircle2, Loader2, Power, RefreshCw, Trash2, XCircle } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useConfirm } from '@/components/ui/confirm-dialog'
import {
  deleteCredential,
  getCredentialModels,
  setCredentialDisabled,
  testCredentialResponse,
} from '@/api/credentials'
import { extractErrorMessage } from '@/lib/utils'
import type {
  AvailableModelItem,
  CredentialResponseTestResponse,
  CredentialStatusItem,
  ProbeDisposition,
  ProbeReasonCode,
} from '@/types/api'

const DEFAULT_RESPONSE_TEST_MODEL = 'claude-sonnet-4-6'

type TestStatus = 'pending' | 'running' | 'success' | 'failed' | 'disposed' | 'disabled'

interface TestRow {
  id: number
  status: TestStatus
  result?: CredentialResponseTestResponse
  error?: string
  /** 处置动作失败时的错误信息 */
  disposeError?: string
}

interface CredentialResponseTestDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  credentials: CredentialStatusItem[]
  initialIds: number[]
  /** 删除等处置成功后通知父组件（可选，仍会 invalidate credentials） */
  onDisposed?: () => void
}

function labelForCredential(c: CredentialStatusItem | undefined) {
  if (!c) return ''
  const email = c.email?.trim()
  return email || c.maskedApiKey || c.endpoint || ''
}

/** 缺字段时按 unknown 处理，不在前端用正则猜原因 */
function normalizeDisposition(result?: CredentialResponseTestResponse): ProbeDisposition {
  if (!result) return 'unknown'
  if (result.success) return result.disposition ?? 'keep'
  return result.disposition ?? 'unknown'
}

function normalizeReasonCode(result?: CredentialResponseTestResponse): ProbeReasonCode {
  if (!result) return 'unknown'
  if (result.success) return result.reasonCode ?? 'healthy'
  return result.reasonCode ?? 'unknown'
}

function dispositionLabel(d: ProbeDisposition): string {
  switch (d) {
    case 'keep':
      return '保留'
    case 'deleteCandidate':
      return '建议删除'
    case 'disableCandidate':
      return '建议禁用'
    case 'cooldown':
      return '冷却'
    case 'environmentError':
      return '环境异常'
    default:
      return '未知'
  }
}

function dispositionBadgeVariant(
  d: ProbeDisposition,
): 'success' | 'destructive' | 'warning' | 'secondary' | 'outline' {
  switch (d) {
    case 'keep':
      return 'success'
    case 'deleteCandidate':
      return 'destructive'
    case 'disableCandidate':
      return 'warning'
    case 'cooldown':
      return 'secondary'
    case 'environmentError':
    case 'unknown':
    default:
      return 'outline'
  }
}

function reasonLabelText(row: TestRow): string {
  if (row.result?.reasonLabel?.trim()) return row.result.reasonLabel.trim()
  const code = normalizeReasonCode(row.result)
  switch (code) {
    case 'healthy':
      return '健康'
    case 'suspended':
      return '账号封禁'
    case 'invalidRefreshToken':
      return '刷新令牌无效'
    case 'quotaExceeded':
      return '额度耗尽'
    case 'tooManyFailures':
      return '连续失败过多'
    case 'rateLimited':
      return '限流'
    case 'networkError':
      return '网络错误'
    case 'timeout':
      return '超时'
    case 'upstream5xx':
      return '上游 5xx'
    case 'invalidConfig':
      return '配置无效'
    default:
      return '未知'
  }
}

function statusBadge(row: TestRow) {
  if (row.status === 'running') {
    return (
      <Badge variant="secondary" className="gap-1">
        <Loader2 className="h-3 w-3 animate-spin" />
        测试中
      </Badge>
    )
  }
  if (row.status === 'disposed') {
    return (
      <Badge variant="secondary" className="gap-1">
        已删除
      </Badge>
    )
  }
  if (row.status === 'disabled') {
    return (
      <Badge variant="warning" className="gap-1">
        已禁用
      </Badge>
    )
  }
  if (row.status === 'success') {
    return (
      <Badge variant="outline" className="gap-1 border-green-500/50 text-green-600 dark:text-green-400">
        <CheckCircle2 className="h-3 w-3" />
        正常
      </Badge>
    )
  }
  if (row.status === 'failed') {
    return (
      <Badge variant="outline" className="gap-1 border-destructive/50 text-destructive">
        <XCircle className="h-3 w-3" />
        异常
      </Badge>
    )
  }
  return <Badge variant="outline">待测</Badge>
}

export function CredentialResponseTestDialog({
  open,
  onOpenChange,
  credentials,
  initialIds,
  onDisposed,
}: CredentialResponseTestDialogProps) {
  const confirm = useConfirm()
  const queryClient = useQueryClient()
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
  const [model, setModel] = useState(DEFAULT_RESPONSE_TEST_MODEL)
  const [models, setModels] = useState<AvailableModelItem[]>([])
  const [loadingModels, setLoadingModels] = useState(false)
  const [testing, setTesting] = useState(false)
  const [disposing, setDisposing] = useState(false)
  const [runIds, setRunIds] = useState<number[]>([])
  const [rows, setRows] = useState<Map<number, TestRow>>(new Map())
  /** 结果行处置勾选（与上方“要测哪些凭据”的 selectedIds 独立） */
  const [resultSelectedIds, setResultSelectedIds] = useState<Set<number>>(new Set())
  const initializedKeyRef = useRef<string | null>(null)

  const enabledCredentials = useMemo(
    () => credentials.filter((c) => !c.disabled),
    [credentials],
  )
  const enabledCredentialIds = useMemo(
    () => new Set(enabledCredentials.map((c) => c.id)),
    [enabledCredentials],
  )
  const selectedCount = selectedIds.size
  const firstSelectedId = selectedIds.values().next().value as number | undefined

  useEffect(() => {
    if (!open) {
      initializedKeyRef.current = null
      return
    }
    const initKey = initialIds.join(',')
    if (initializedKeyRef.current === initKey) return

    const next = initialIds.filter((id) => enabledCredentialIds.has(id))
    setSelectedIds(new Set(next.length > 0 ? next : enabledCredentials.slice(0, 1).map((c) => c.id)))
    setRows(new Map())
    setRunIds([])
    setResultSelectedIds(new Set())
    setModels([])
    setModel(DEFAULT_RESPONSE_TEST_MODEL)
    initializedKeyRef.current = initKey
  }, [open, initialIds, enabledCredentialIds, enabledCredentials])

  const toggle = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleResult = (id: number) => {
    setResultSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleLoadModels = async () => {
    const id = firstSelectedId
    if (!id) {
      toast.error('请先选择凭据')
      return
    }
    setLoadingModels(true)
    try {
      const res = await getCredentialModels(id)
      setModels(res.models)
      if (res.models.length > 0 && !res.models.some((m) => m.modelId === model)) {
        setModel(res.models[0].modelId)
      }
      toast.success(`已获取 ${res.models.length} 个模型`)
    } catch (err) {
      toast.error('获取模型失败: ' + extractErrorMessage(err))
    } finally {
      setLoadingModels(false)
    }
  }

  const handleRun = async () => {
    const ids = Array.from(selectedIds)
    if (ids.length === 0) {
      toast.error('请先选择凭据')
      return
    }
    const targetModel = model.trim() || DEFAULT_RESPONSE_TEST_MODEL
    setTesting(true)
    setRunIds(ids)
    setResultSelectedIds(new Set())
    setRows(new Map(ids.map((id) => [id, { id, status: 'pending' as TestStatus }])))

    let ok = 0
    let failed = 0
    const deleteCandidates = new Set<number>()

    for (const id of ids) {
      setRows((prev) => new Map(prev).set(id, { id, status: 'running' }))
      try {
        const result = await testCredentialResponse(id, { model: targetModel })
        if (result.success) ok += 1
        else failed += 1
        const disposition = normalizeDisposition(result)
        if (disposition === 'deleteCandidate') {
          deleteCandidates.add(id)
        }
        setRows((prev) =>
          new Map(prev).set(id, {
            id,
            status: result.success ? 'success' : 'failed',
            result,
            error: result.error,
          }),
        )
      } catch (err) {
        failed += 1
        // 网络/客户端异常：按 environment/unknown，不默认勾选删除
        setRows((prev) =>
          new Map(prev).set(id, {
            id,
            status: 'failed',
            error: extractErrorMessage(err),
          }),
        )
      }
    }

    setResultSelectedIds(deleteCandidates)
    setTesting(false)
    if (failed === 0) toast.success(`响应测试完成：${ok} 个正常`)
    else toast.warning(`响应测试完成：正常 ${ok}，异常 ${failed}`)
  }

  const resultRows = runIds.length > 0
    ? runIds.map((id) => rows.get(id) ?? { id, status: 'pending' as TestStatus })
    : Array.from(rows.values())

  const actionableResultRows = resultRows.filter(
    (r) => r.status === 'failed' || r.status === 'success',
  )
  const selectedResultCount = resultSelectedIds.size
  const deleteCandidateCount = actionableResultRows.filter(
    (r) => normalizeDisposition(r.result) === 'deleteCandidate',
  ).length

  const handleBatchDelete = async () => {
    const ids = Array.from(resultSelectedIds).filter((id) => {
      const row = rows.get(id)
      return row && row.status !== 'disposed' && row.status !== 'pending' && row.status !== 'running'
    })
    if (ids.length === 0) {
      toast.error('请先勾选要删除的结果行')
      return
    }

    // 按原因摘要，便于二次确认
    const reasonSummary = ids
      .map((id) => {
        const row = rows.get(id)
        if (!row) return `#${id}`
        const label = reasonLabelText(row)
        const d = normalizeDisposition(row.result)
        return `#${id}（${dispositionLabel(d)} / ${label}）`
      })
      .slice(0, 8)
      .join('、')
    const more = ids.length > 8 ? ` 等 ${ids.length} 个` : ''

    if (
      !(await confirm({
        title: '硬删除测试结果凭据',
        description: (
          <span className="space-y-1 block">
            <span className="block">
              确定硬删除 {ids.length} 个凭据吗？此操作无法撤销（不是进回收站）。
            </span>
            <span className="block text-xs text-muted-foreground">
              {reasonSummary}
              {more}
            </span>
            <span className="block text-xs text-muted-foreground">
              环境异常 / 限流 / 未知原因默认不会预选；请确认所选非误删。
            </span>
          </span>
        ),
        confirmText: '硬删除',
        destructive: true,
      }))
    ) {
      return
    }

    setDisposing(true)
    let s = 0
    let f = 0
    for (const id of ids) {
      try {
        await deleteCredential(id)
        s += 1
        setRows((prev) => {
          const cur = prev.get(id)
          if (!cur) return prev
          return new Map(prev).set(id, {
            ...cur,
            status: 'disposed',
            disposeError: undefined,
          })
        })
        setResultSelectedIds((prev) => {
          const next = new Set(prev)
          next.delete(id)
          return next
        })
        // 同步从待测列表去掉已删账号
        setSelectedIds((prev) => {
          const next = new Set(prev)
          next.delete(id)
          return next
        })
      } catch (err) {
        f += 1
        setRows((prev) => {
          const cur = prev.get(id)
          if (!cur) return prev
          return new Map(prev).set(id, {
            ...cur,
            disposeError: extractErrorMessage(err),
          })
        })
      }
    }
    setDisposing(false)

    await queryClient.invalidateQueries({ queryKey: ['credentials'] })
    await queryClient.invalidateQueries({ queryKey: ['credentials-trash'] })
    onDisposed?.()

    if (f === 0) toast.success(`已删除 ${s} 个凭据`)
    else toast.warning(`删除完成：成功 ${s}，失败 ${f}`)
  }

  const handleBatchDisable = async () => {
    const ids = Array.from(resultSelectedIds).filter((id) => {
      const row = rows.get(id)
      return (
        row &&
        row.status !== 'disposed' &&
        row.status !== 'disabled' &&
        row.status !== 'pending' &&
        row.status !== 'running'
      )
    })
    if (ids.length === 0) {
      toast.error('请先勾选要禁用的结果行')
      return
    }

    const reasonSummary = ids
      .map((id) => {
        const row = rows.get(id)
        if (!row) return `#${id}`
        const label = reasonLabelText(row)
        const d = normalizeDisposition(row.result)
        return `#${id}（${dispositionLabel(d)} / ${label}）`
      })
      .slice(0, 8)
      .join('、')
    const more = ids.length > 8 ? ` 等 ${ids.length} 个` : ''

    if (
      !(await confirm({
        title: '禁用测试结果凭据',
        description: (
          <span className="space-y-1 block">
            <span className="block">
              确定禁用 {ids.length} 个凭据吗？将标记为 Manual 禁用，可稍后重新启用；不会硬删除。
            </span>
            <span className="block text-xs text-muted-foreground">
              {reasonSummary}
              {more}
            </span>
          </span>
        ),
        confirmText: '禁用',
      }))
    ) {
      return
    }

    setDisposing(true)
    let s = 0
    let f = 0
    for (const id of ids) {
      try {
        await setCredentialDisabled(id, true)
        s += 1
        setRows((prev) => {
          const cur = prev.get(id)
          if (!cur) return prev
          return new Map(prev).set(id, {
            ...cur,
            status: 'disabled',
            disposeError: undefined,
          })
        })
        setResultSelectedIds((prev) => {
          const next = new Set(prev)
          next.delete(id)
          return next
        })
        setSelectedIds((prev) => {
          const next = new Set(prev)
          next.delete(id)
          return next
        })
      } catch (err) {
        f += 1
        setRows((prev) => {
          const cur = prev.get(id)
          if (!cur) return prev
          return new Map(prev).set(id, {
            ...cur,
            disposeError: extractErrorMessage(err),
          })
        })
      }
    }
    setDisposing(false)

    await queryClient.invalidateQueries({ queryKey: ['credentials'] })
    onDisposed?.()

    if (f === 0) toast.success(`已禁用 ${s} 个凭据`)
    else toast.warning(`禁用完成：成功 ${s}，失败 ${f}`)
  }

  const busy = testing || disposing

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>测试响应</DialogTitle>
        </DialogHeader>

        <div className="flex-1 space-y-4 overflow-y-auto py-2 pr-1">
          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
            {models.length > 0 ? (
              <Select value={model} onValueChange={setModel} disabled={busy}>
                <SelectTrigger className="h-10 rounded-xl px-3.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {models.map((m) => (
                    <SelectItem key={m.modelId} value={m.modelId}>
                      {m.modelName || m.modelId}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                disabled={busy}
                className="font-mono text-sm"
              />
            )}
            <Button
              type="button"
              variant="outline"
              onClick={handleLoadModels}
              disabled={busy || loadingModels || !firstSelectedId}
            >
              <RefreshCw className={loadingModels ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
              模型列表
            </Button>
          </div>

          <div className="rounded-md border">
            <div className="flex items-center justify-between border-b px-3 py-2 text-sm">
              <span className="font-medium">凭据</span>
              <Badge variant="secondary">已选 {selectedCount}</Badge>
            </div>
            <div className="max-h-48 overflow-y-auto p-2 space-y-1">
              {enabledCredentials.length === 0 ? (
                <div className="py-6 text-center text-sm text-muted-foreground">没有可测试的启用凭据</div>
              ) : (
                enabledCredentials.map((credential) => (
                  <label
                    key={credential.id}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent/50"
                  >
                    <Checkbox
                      checked={selectedIds.has(credential.id)}
                      onCheckedChange={() => toggle(credential.id)}
                      disabled={busy}
                    />
                    <span className="shrink-0 font-medium">#{credential.id}</span>
                    <span className="min-w-0 truncate text-muted-foreground">
                      {labelForCredential(credential)}
                    </span>
                  </label>
                ))
              )}
            </div>
          </div>

          {resultRows.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>结果摘要</span>
                <Badge variant="secondary">
                  建议删除 {deleteCandidateCount}
                </Badge>
                <Badge variant="outline">
                  已勾选处置 {selectedResultCount}
                </Badge>
              </div>
              <div className="rounded-md border divide-y">
                {resultRows.map((row) => {
                  const credential = credentials.find((c) => c.id === row.id)
                  const detail = row.result?.responseSnippet || row.error
                  const disposition = normalizeDisposition(row.result)
                  const showDisposition =
                    row.status === 'success' ||
                    row.status === 'failed' ||
                    row.status === 'disposed' ||
                    row.status === 'disabled'
                  const canSelect =
                    row.status === 'failed' || row.status === 'success'
                  return (
                    <div key={row.id} className="space-y-1 px-3 py-2 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          {canSelect ? (
                            <Checkbox
                              checked={resultSelectedIds.has(row.id)}
                              onCheckedChange={() => toggleResult(row.id)}
                              disabled={busy}
                              aria-label={`选择 #${row.id} 进行处置`}
                            />
                          ) : (
                            <span className="inline-block h-4 w-4 shrink-0" />
                          )}
                          <span className="shrink-0 font-medium">#{row.id}</span>
                          <span className="truncate text-muted-foreground">
                            {labelForCredential(credential)}
                          </span>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                          {showDisposition && (
                            <Badge variant={dispositionBadgeVariant(disposition)}>
                              {dispositionLabel(disposition)}
                            </Badge>
                          )}
                          {showDisposition &&
                            row.status !== 'disposed' &&
                            row.status !== 'disabled' && (
                            <Badge variant="outline" className="max-w-[10rem] truncate">
                              {reasonLabelText(row)}
                            </Badge>
                          )}
                          {row.result?.endpoint && (
                            <Badge variant="outline" className="font-mono text-[10px]">
                              {row.result.endpoint}
                            </Badge>
                          )}
                          {row.result?.httpStatus != null && (
                            <Badge variant="outline" className="tabular-nums">
                              HTTP {row.result.httpStatus}
                            </Badge>
                          )}
                          {row.result &&
                            row.status !== 'disposed' &&
                            row.status !== 'disabled' && (
                            <Badge variant="secondary" className="tabular-nums">
                              {row.result.latencyMs}ms
                            </Badge>
                          )}
                          {statusBadge(row)}
                        </div>
                      </div>
                      {detail &&
                        row.status !== 'disposed' &&
                        row.status !== 'disabled' && (
                        <div className="break-words rounded bg-secondary/50 px-2 py-1 font-mono text-[11px] text-muted-foreground">
                          {detail}
                        </div>
                      )}
                      {row.disposeError && (
                        <div className="break-words rounded bg-destructive/10 px-2 py-1 text-[11px] text-destructive">
                          处置失败：{row.disposeError}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            关闭
          </Button>
          {actionableResultRows.length > 0 && (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={handleBatchDisable}
                disabled={busy || selectedResultCount === 0}
              >
                {disposing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Power className="h-4 w-4" />
                )}
                {disposing ? '处置中' : `禁用已选 (${selectedResultCount})`}
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={handleBatchDelete}
                disabled={busy || selectedResultCount === 0}
              >
                {disposing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                {disposing ? '处置中' : `硬删除已选 (${selectedResultCount})`}
              </Button>
            </>
          )}
          <Button type="button" onClick={handleRun} disabled={busy || selectedCount === 0}>
            {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Activity className="h-4 w-4" />}
            {testing ? '测试中' : '开始测试'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
