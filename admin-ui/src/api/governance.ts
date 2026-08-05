/**
 * 账号治理 Admin API（P1 回收站 / 卫生任务，P2 导入批次）。
 *
 * 路径约定（与 design.md 对齐，camelCase body）：
 * - GET|PUT  /config/credential-hygiene
 * - GET      /credentials/trash
 * - POST     /credentials/{id}/restore
 * - DELETE   /credentials/{id}/purge
 * - POST     /credentials/hygiene/run
 * - GET      /credentials/import-batches
 * - GET      /credentials/import-batches/{batchId}
 * - POST     /credentials/import-batches/{batchId}/dispose
 *
 * 后端未部署时会 404；调用方应展示清晰失败态，勿伪造数据。
 */
import axios from 'axios'
import { storage } from '@/lib/storage'
import type {
  TrashCredentialsResponse,
  RestoreCredentialResponse,
  PurgeCredentialResponse,
  CredentialHygieneConfig,
  CredentialHygieneConfigPatch,
  HygieneRunRequest,
  HygieneRunResponse,
  ImportBatchesResponse,
  ImportBatchDetailResponse,
  BatchDisposeRequest,
  BatchDisposeResponse,
} from '@/types/governance'

const api = axios.create({
  baseURL: '/api/admin',
  timeout: 30000,
  headers: { 'Content-Type': 'application/json' },
})

api.interceptors.request.use((config) => {
  const apiKey = storage.getApiKey()
  if (apiKey) config.headers['x-api-key'] = apiKey
  return config
})

// ============ 回收站 ============

/** 列出 quarantine / trash 中的凭据（不可调度） */
export async function listTrashCredentials(): Promise<TrashCredentialsResponse> {
  const { data } = await api.get<TrashCredentialsResponse>('/credentials/trash')
  return data
}

/** 从回收站恢复为可调度（清 lifecycle 时间字段） */
export async function restoreCredential(id: number): Promise<RestoreCredentialResponse> {
  const { data } = await api.post<RestoreCredentialResponse>(
    `/credentials/${id}/restore`,
  )
  return data
}

/** 明确硬删除（purge）；需 UI 二次确认 */
export async function purgeCredential(id: number): Promise<PurgeCredentialResponse> {
  const { data } = await api.delete<PurgeCredentialResponse>(
    `/credentials/${id}/purge`,
  )
  return data
}

// ============ 卫生配置 ============

export async function getCredentialHygieneConfig(): Promise<CredentialHygieneConfig> {
  const { data } = await api.get<CredentialHygieneConfig>('/config/credential-hygiene')
  return data
}

export async function setCredentialHygieneConfig(
  patch: CredentialHygieneConfigPatch,
): Promise<CredentialHygieneConfig> {
  const { data } = await api.put<CredentialHygieneConfig>(
    '/config/credential-hygiene',
    patch,
  )
  return data
}

/** 手动触发一轮卫生任务（可强制 dry-run） */
export async function runCredentialHygiene(
  req: HygieneRunRequest = {},
): Promise<HygieneRunResponse> {
  const { data } = await api.post<HygieneRunResponse>(
    '/credentials/hygiene/run',
    req,
    // 扫描大池可能较慢
    { timeout: 120000 },
  )
  return data
}

// ============ 导入批次 ============

export async function listImportBatches(): Promise<ImportBatchesResponse> {
  const { data } = await api.get<ImportBatchesResponse>('/credentials/import-batches')
  return data
}

export async function getImportBatch(
  batchId: string,
): Promise<ImportBatchDetailResponse> {
  const { data } = await api.get<ImportBatchDetailResponse>(
    `/credentials/import-batches/${encodeURIComponent(batchId)}`,
  )
  return data
}

/** 整批处置入口：删除 / 禁用 / 恢复 / purge */
export async function disposeImportBatch(
  batchId: string,
  req: BatchDisposeRequest,
): Promise<BatchDisposeResponse> {
  const { data } = await api.post<BatchDisposeResponse>(
    `/credentials/import-batches/${encodeURIComponent(batchId)}/dispose`,
    req,
    { timeout: 120000 },
  )
  return data
}
