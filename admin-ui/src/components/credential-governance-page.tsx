/**
 * 账号治理页：P1 回收站 + 卫生配置，P2 导入批次。
 * 可独立挂到 App hash tab，或由 Dashboard 内嵌。
 * 不依赖 P0 测试响应弹窗。
 */
import { useState, type ReactNode } from 'react'
import { Recycle, ShieldCheck, Boxes } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { CredentialTrashPanel } from '@/components/credential-trash-panel'
import { CredentialHygienePanel } from '@/components/credential-hygiene-panel'
import { ImportBatchesPanel } from '@/components/import-batches-panel'

type GovernanceSection = 'trash' | 'hygiene' | 'batches'

const SECTIONS: {
  key: GovernanceSection
  label: string
  icon: ReactNode
}[] = [
  {
    key: 'trash',
    label: '回收站',
    icon: <Recycle className="h-3.5 w-3.5" />,
  },
  {
    key: 'hygiene',
    label: '自动卫生',
    icon: <ShieldCheck className="h-3.5 w-3.5" />,
  },
  {
    key: 'batches',
    label: '导入批次',
    icon: <Boxes className="h-3.5 w-3.5" />,
  },
]

export interface CredentialGovernancePageProps {
  /** 初始子分区；默认回收站 */
  initialSection?: GovernanceSection
}

export function CredentialGovernancePage({
  initialSection = 'trash',
}: CredentialGovernancePageProps) {
  const [section, setSection] = useState<GovernanceSection>(initialSection)

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">账号治理</h2>
        <p className="text-sm text-muted-foreground mt-1">
          回收站恢复 / 明确 purge、自动卫生安全阀与 dry-run、导入批次质量与整批处置。
          后端 API 未部署时会明确提示，不会伪造状态。
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1 rounded-full border border-border/60 p-0.5 w-fit">
        {SECTIONS.map((s) => (
          <Button
            key={s.key}
            size="sm"
            variant={section === s.key ? 'default' : 'ghost'}
            className={cn('h-7 rounded-full px-3 text-xs')}
            onClick={() => setSection(s.key)}
          >
            {s.icon}
            {s.label}
          </Button>
        ))}
      </div>

      {section === 'trash' && <CredentialTrashPanel />}
      {section === 'hygiene' && <CredentialHygienePanel />}
      {section === 'batches' && <ImportBatchesPanel />}
    </div>
  )
}

/** 供主会话接线时按需 re-export 子面板 */
export {
  CredentialTrashPanel,
  CredentialHygienePanel,
  ImportBatchesPanel,
}
