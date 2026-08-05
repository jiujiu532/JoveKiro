/**
 * 账号治理 React Query hooks。
 * 变更后同步 invalidate trash / credentials / batches / hygiene 配置。
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  listTrashCredentials,
  restoreCredential,
  purgeCredential,
  getCredentialHygieneConfig,
  setCredentialHygieneConfig,
  runCredentialHygiene,
  listImportBatches,
  getImportBatch,
  disposeImportBatch,
} from '@/api/governance'
import type {
  CredentialHygieneConfigPatch,
  HygieneRunRequest,
  BatchDisposeRequest,
} from '@/types/governance'

export const governanceKeys = {
  trash: ['credentials-trash'] as const,
  hygieneConfig: ['credentialHygieneConfig'] as const,
  batches: ['import-batches'] as const,
  batch: (batchId: string) => ['import-batches', batchId] as const,
}

// ============ 回收站 ============

export function useTrashCredentials(enabled = true) {
  return useQuery({
    queryKey: governanceKeys.trash,
    queryFn: listTrashCredentials,
    enabled,
    refetchInterval: 30000,
    retry: false, // 后端未部署时 404 不重试轰炸
  })
}

export function useRestoreCredential() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => restoreCredential(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: governanceKeys.trash })
      qc.invalidateQueries({ queryKey: ['credentials'] })
      qc.invalidateQueries({ queryKey: governanceKeys.batches })
    },
  })
}

export function usePurgeCredential() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => purgeCredential(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: governanceKeys.trash })
      qc.invalidateQueries({ queryKey: ['credentials'] })
      qc.invalidateQueries({ queryKey: governanceKeys.batches })
    },
  })
}

// ============ 卫生配置 / 手动执行 ============

export function useCredentialHygieneConfig(enabled = true) {
  return useQuery({
    queryKey: governanceKeys.hygieneConfig,
    queryFn: getCredentialHygieneConfig,
    enabled,
    staleTime: 5000,
    retry: false,
  })
}

export function useSetCredentialHygieneConfig() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: CredentialHygieneConfigPatch) =>
      setCredentialHygieneConfig(patch),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: governanceKeys.hygieneConfig })
    },
  })
}

export function useRunCredentialHygiene() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (req: HygieneRunRequest = {}) => runCredentialHygiene(req),
    onSuccess: (res) => {
      // dry-run 不改状态，但仍可刷新配置观测；真实执行需刷新列表与批次聚合
      if (!res.dryRun) {
        qc.invalidateQueries({ queryKey: governanceKeys.trash })
        qc.invalidateQueries({ queryKey: ['credentials'] })
        qc.invalidateQueries({ queryKey: governanceKeys.batches })
      }
      qc.invalidateQueries({ queryKey: governanceKeys.hygieneConfig })
    },
  })
}

// ============ 导入批次 ============

export function useImportBatches(enabled = true) {
  return useQuery({
    queryKey: governanceKeys.batches,
    queryFn: listImportBatches,
    enabled,
    refetchInterval: 30000,
    retry: false,
  })
}

export function useImportBatch(batchId: string | null) {
  return useQuery({
    queryKey: governanceKeys.batch(batchId ?? ''),
    queryFn: () => getImportBatch(batchId!),
    enabled: !!batchId,
    retry: false,
  })
}

export function useDisposeImportBatch() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      batchId,
      req,
    }: {
      batchId: string
      req: BatchDisposeRequest
    }) => disposeImportBatch(batchId, req),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: governanceKeys.batches })
      qc.invalidateQueries({ queryKey: governanceKeys.batch(vars.batchId) })
      qc.invalidateQueries({ queryKey: governanceKeys.trash })
      qc.invalidateQueries({ queryKey: ['credentials'] })
    },
  })
}
