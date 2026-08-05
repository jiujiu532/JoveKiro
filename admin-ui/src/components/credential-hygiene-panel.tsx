/**
 * 凭据自动卫生配置 + 手动 dry-run / 执行结果面板。
 * 安全默认：关闭、dry-run、单轮上限、最低可用数；不伪造后端配置。
 */
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import {
  ShieldCheck, ShieldAlert, Play, FlaskConical, RefreshCw, AlertTriangle, Save,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import {
  useCredentialHygieneConfig,
  useSetCredentialHygieneConfig,
  useRunCredentialHygiene,
} from '@/hooks/use-governance'
import { useConfirm } from '@/components/ui/confirm-dialog'
import { extractErrorMessage } from '@/lib/utils'
import {
  formatIntervalSecs,
  hygieneActedCount,
  hygieneActionCredentialId,
  hygieneActionLabel,
  hygieneStoppedLabel,
  isGovernanceApiUnavailable,
} from '@/lib/governance-utils'
import {
  DEFAULT_CREDENTIAL_HYGIENE_CONFIG,
  type CredentialHygieneConfig,
  type CredentialHygieneConfigPatch,
  type HygieneRunResponse,
} from '@/types/governance'

const INTERVAL_PRESETS = [
  { secs: 1800, label: '30 分' },
  { secs: 3600, label: '1 小时' },
  { secs: 21600, label: '6 小时' },
  { secs: 86400, label: '1 天' },
]

export function CredentialHygienePanel() {
  const { data, isLoading, error, refetch, isFetching } = useCredentialHygieneConfig()
  const setCfg = useSetCredentialHygieneConfig()
  const runHygiene = useRunCredentialHygiene()
  const confirm = useConfirm()

  const unavailable = error != null && isGovernanceApiUnavailable(error)
  const otherError = error != null && !unavailable

  const [draft, setDraft] = useState<CredentialHygieneConfig>(
    DEFAULT_CREDENTIAL_HYGIENE_CONFIG,
  )
  const [lastRun, setLastRun] = useState<HygieneRunResponse | null>(null)

  useEffect(() => {
    if (data) setDraft(data)
  }, [data])

  const busy = setCfg.isPending || runHygiene.isPending || isLoading

  const patchField = <K extends keyof CredentialHygieneConfig>(
    key: K,
    value: CredentialHygieneConfig[K],
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }))
  }

  const savePatch = (patch: CredentialHygieneConfigPatch, msg: string) => {
    setCfg.mutate(patch, {
      onSuccess: (cfg) => {
        setDraft(cfg)
        toast.success(msg)
      },
      onError: (e) => toast.error('保存失败：' + extractErrorMessage(e)),
    })
  }

  const handleSaveAll = () => {
    if (draft.retentionDays < 1 || draft.retentionDays > 365) {
      toast.error('保留天数需在 1–365')
      return
    }
    if (draft.maxActionsPerRun < 1 || draft.maxActionsPerRun > 10000) {
      toast.error('单轮上限需在 1–10000')
      return
    }
    if (draft.minAvailable < 0 || draft.minAvailable > 100000) {
      toast.error('最低可用数需在 0–100000')
      return
    }
    if (draft.intervalSecs < 60 || draft.intervalSecs > 86400 * 7) {
      toast.error('巡检间隔需在 60 秒–7 天')
      return
    }
    savePatch(
      {
        enabled: draft.enabled,
        dryRun: draft.dryRun,
        intervalSecs: draft.intervalSecs,
        retentionDays: draft.retentionDays,
        maxActionsPerRun: draft.maxActionsPerRun,
        minAvailable: draft.minAvailable,
        autoQuarantineSuspended: draft.autoQuarantineSuspended,
        autoQuarantineInvalidRefreshToken: draft.autoQuarantineInvalidRefreshToken,
      },
      '卫生配置已保存',
    )
  }

  const handleRun = async (forceDryRun: boolean) => {
    const effectiveDryRun = forceDryRun || draft.dryRun
    if (!forceDryRun) {
      const ok = await confirm({
        title: effectiveDryRun ? '按当前配置执行 dry-run？' : '执行真实卫生任务？',
        description: effectiveDryRun
          ? '当前配置为 dry-run，只生成报告，不会修改凭据。Manual 账号不会被自动清理。'
          : '将按当前配置隔离 / 到期 purge，不可静默撤销。Manual 账号不会被自动清理。建议先 dry-run。',
        confirmText: effectiveDryRun ? '执行 dry-run' : '真实执行',
        destructive: !effectiveDryRun,
      })
      if (!ok) return
    }
    try {
      const res = await runHygiene.mutateAsync({ dryRun: effectiveDryRun })
      setLastRun(res)
      const acted = hygieneActedCount(res)
      toast.success(
        res.dryRun
          ? `Dry-run 完成：扫描 ${res.scanned}，拟隔离 ${res.quarantined ?? 0}，拟 purge ${res.purged ?? 0}（合计 ${acted}）`
          : `执行完成：扫描 ${res.scanned}，隔离 ${res.quarantined ?? 0}，purge ${res.purged ?? 0}（合计 ${acted}）`,
      )
    } catch (e) {
      toast.error('执行失败：' + extractErrorMessage(e))
    }
  }

  if (unavailable) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground space-y-2">
          <AlertTriangle className="h-7 w-7 mx-auto text-amber-500" />
          <p className="font-medium text-foreground">卫生配置 API 尚未就绪</p>
          <p>
            后端未提供 <code className="text-xs">/api/admin/config/credential-hygiene</code>。
            安全默认应为：关闭 + dry-run。
          </p>
        </CardContent>
      </Card>
    )
  }

  if (otherError) {
    return (
      <Card>
        <CardContent className="py-6 text-center text-sm text-destructive">
          加载失败：{extractErrorMessage(error)}
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold flex items-center gap-2">
            {draft.enabled ? (
              <ShieldAlert className="h-4 w-4 text-amber-500" />
            ) : (
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
            )}
            自动卫生
          </h3>
          <p className="text-sm text-muted-foreground mt-1">
            默认关闭且 dry-run。Suspended 可进回收站；额度 / 网络 / 429 不硬删；Manual 不自动清理。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={isFetching}
            onClick={() => refetch()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            刷新
          </Button>
          <Button size="sm" disabled={busy} onClick={handleSaveAll}>
            <Save className="h-3.5 w-3.5" />
            保存配置
          </Button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">开关与安全默认</CardTitle>
            <CardDescription className="text-xs">
              关闭后 tick 立即跳过；dry-run 只出报告不改凭据。
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <ToggleRow
              title={draft.enabled ? '任务已启用' : '任务已关闭'}
              desc="后台定时巡检 / 隔离 / 到期 purge"
              checked={draft.enabled}
              disabled={busy}
              onChange={(v) => {
                patchField('enabled', v)
                savePatch({ enabled: v }, v ? '已开启自动卫生' : '已关闭自动卫生')
              }}
            />
            <ToggleRow
              title={draft.dryRun ? 'Dry-run 模式' : '真实执行模式'}
              desc="建议保持 dry-run，确认规则后再关闭"
              checked={draft.dryRun}
              disabled={busy}
              onChange={(v) => {
                patchField('dryRun', v)
                savePatch({ dryRun: v }, v ? '已切换为 dry-run' : '已切换为真实执行')
              }}
            />
            <ToggleRow
              title="自动隔离 Suspended"
              desc="TEMPORARILY_SUSPENDED / Suspended 进入回收站"
              checked={draft.autoQuarantineSuspended}
              disabled={busy}
              onChange={(v) => {
                patchField('autoQuarantineSuspended', v)
                savePatch(
                  { autoQuarantineSuspended: v },
                  v ? '已开启 Suspended 自动隔离' : '已关闭 Suspended 自动隔离',
                )
              }}
            />
            <ToggleRow
              title="自动隔离无效 RefreshToken"
              desc="默认关闭；开启后 invalid_grant 进入回收站"
              checked={draft.autoQuarantineInvalidRefreshToken}
              disabled={busy}
              onChange={(v) => {
                patchField('autoQuarantineInvalidRefreshToken', v)
                savePatch(
                  { autoQuarantineInvalidRefreshToken: v },
                  v ? '已开启无效 RefreshToken 自动隔离' : '已关闭该规则',
                )
              }}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">阈值与安全阀</CardTitle>
            <CardDescription className="text-xs">
              单轮上限与最低可用数防止误清空池子。
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium">
                巡检间隔（当前 {formatIntervalSecs(draft.intervalSecs)}）
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {INTERVAL_PRESETS.map((p) => (
                  <Button
                    key={p.secs}
                    size="sm"
                    variant={draft.intervalSecs === p.secs ? 'default' : 'outline'}
                    className="h-7 text-xs"
                    disabled={busy}
                    onClick={() => {
                      patchField('intervalSecs', p.secs)
                      savePatch(
                        { intervalSecs: p.secs },
                        `巡检间隔已设为 ${p.label}`,
                      )
                    }}
                  >
                    {p.label}
                  </Button>
                ))}
              </div>
            </div>

            <NumberField
              label="回收站保留天数"
              value={draft.retentionDays}
              min={1}
              max={365}
              disabled={busy}
              onChange={(n) => patchField('retentionDays', n)}
            />
            <NumberField
              label="单轮最大动作数"
              value={draft.maxActionsPerRun}
              min={1}
              max={10000}
              disabled={busy}
              onChange={(n) => patchField('maxActionsPerRun', n)}
            />
            <NumberField
              label="最低可用账号数（安全阀）"
              value={draft.minAvailable}
              min={0}
              max={100000}
              disabled={busy}
              onChange={(n) => patchField('minAvailable', n)}
            />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">手动执行</CardTitle>
          <CardDescription className="text-xs">
            先 dry-run 看报告；真实执行仍受开关与安全阀约束。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => handleRun(true)}
            >
              <FlaskConical className="h-3.5 w-3.5" />
              {runHygiene.isPending ? '执行中…' : 'Dry-run 一轮'}
            </Button>
            <Button
              size="sm"
              variant={draft.dryRun ? 'outline' : 'destructive'}
              disabled={busy}
              onClick={() => handleRun(false)}
            >
              <Play className="h-3.5 w-3.5" />
              {draft.dryRun ? '按配置执行 dry-run' : '按配置执行一轮'}
            </Button>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Badge variant={draft.enabled ? 'warning' : 'secondary'}>
                {draft.enabled ? '定时开' : '定时关'}
              </Badge>
              <Badge variant={draft.dryRun ? 'success' : 'destructive'}>
                {draft.dryRun ? '配置 dry-run' : '配置真实执行'}
              </Badge>
            </div>
          </div>

          {lastRun && <HygieneRunResult result={lastRun} />}
        </CardContent>
      </Card>
    </div>
  )
}

function ToggleRow({
  title,
  desc,
  checked,
  disabled,
  onChange,
}: {
  title: string
  desc: string
  checked: boolean
  disabled?: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md bg-secondary/40 px-2.5 py-2">
      <div className="text-xs min-w-0">
        <div className="font-medium">{title}</div>
        <div className="text-muted-foreground leading-snug">{desc}</div>
      </div>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  )
}

function NumberField({
  label,
  value,
  min,
  max,
  disabled,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  disabled?: boolean
  onChange: (n: number) => void
}) {
  return (
    <div className="space-y-1">
      <label className="text-xs font-medium">{label}</label>
      <Input
        type="number"
        min={min}
        max={max}
        className="h-8 text-sm"
        value={value}
        disabled={disabled}
        onChange={(e) => {
          const n = parseInt(e.target.value, 10)
          if (!Number.isNaN(n)) onChange(n)
        }}
      />
    </div>
  )
}

function HygieneRunResult({ result }: { result: HygieneRunResponse }) {
  const stopped = hygieneStoppedLabel(result.stoppedReason)
  const acted = hygieneActedCount(result)
  return (
    <div className="rounded-lg border border-border/60 bg-secondary/20 p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge variant={result.dryRun ? 'secondary' : 'warning'}>
          {result.dryRun ? 'Dry-run' : '真实执行'}
        </Badge>
        {result.enabled === false && (
          <Badge variant="outline" className="text-[10px]">
            定时开关关闭（手动可跑）
          </Badge>
        )}
        <span>扫描 {result.scanned}</span>
        <span>隔离 {result.quarantined ?? 0}</span>
        <span>purge {result.purged ?? 0}</span>
        <span>合计动作 {acted}</span>
        <span>跳过 {result.skipped}</span>
        {stopped && (
          <Badge variant="outline" className="text-[10px]">
            {stopped}
          </Badge>
        )}
      </div>
      {result.actions.length === 0 ? (
        <p className="text-xs text-muted-foreground">本轮无处置动作。</p>
      ) : (
        <ul className="max-h-48 overflow-auto space-y-1 text-xs">
          {result.actions.map((a, idx) => {
            const cid = hygieneActionCredentialId(a)
            const label = hygieneActionLabel(a)
            return (
              <li
                key={`${cid ?? 'x'}-${a.action}-${idx}`}
                className="flex flex-wrap items-center gap-2 rounded bg-background/60 px-2 py-1"
              >
                <span className="font-medium">{cid != null ? `#${cid}` : '—'}</span>
                {label && label !== `#${cid}` && (
                  <span className="text-muted-foreground truncate max-w-[12rem]">{label}</span>
                )}
                <Badge variant="outline" className="text-[10px]">
                  {a.action}
                </Badge>
                {a.reasonLabel || a.reasonCode ? (
                  <span className="text-muted-foreground">
                    {a.reasonLabel || a.reasonCode}
                  </span>
                ) : null}
                {a.success === false && a.error && (
                  <span className="text-destructive truncate max-w-[14rem]">{a.error}</span>
                )}
                {a.dryRun && <Badge variant="secondary" className="text-[10px]">dry</Badge>}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
