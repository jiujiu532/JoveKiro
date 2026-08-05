# 前端账号处置研究

## 关键证据

- `credential-response-test-dialog.tsx:107-321` 打开时只选未禁用账号，逐条串行 pin 测；状态只有 pending/running/success/failed，footer 只有关闭/开始测试。
- 入口在 `dashboard.tsx:1624-1629`（批量）和 `1807`（单卡）；挂载在 `2062-2067`。
- 已有批量硬删 `dashboard.tsx:518-554`，有 confirm；已有单卡 setDisabled；没有任意选中集批量禁用。
- API 在 `admin-ui/src/api/credentials.ts:105-114,179-189,309-311`；hooks 使用 `['credentials']`，约 30 秒轮询并在 mutation 后 invalidate（`hooks/use-credentials.ts:31-36,77-85,145-152`）。
- 类型 `types/api.ts:91-105` 缺 disposition/reasonCode；批次 SSE 有 per-item id 但没有 batchId（`api/credentials.ts:202-223`）。

## 规划结论

P0 扩展结果行显示分类、默认勾选永久候选、批量删除/禁用、数量/原因确认、部分失败和 invalidate；环境/429/未知不可默认删除。P1 新增回收站 Tab、恢复、明确 purge 和 hygiene 配置/dry-run；P2 新增批次列表、质量摘要、筛选和整批处置。前端不维护第二套失败分类，不在无后端状态时假造回收站。
