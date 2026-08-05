# Frontend API & State

---

## HTTP client

- Base path: `/api/admin`
- Header: `x-api-key: <adminApiKey from localStorage>`
- Implementation today: **each** of `api/*.ts` creates its own `axios` instance with interceptors

When touching API layer:

- Prefer adding helpers next to existing modules rather than a third HTTP stack
- If consolidating clients, keep header injection + error shape compatible
- Batch import uses **fetch + SSE** (`ReadableStream`), not axios/EventSource — keep that path for POST+stream

Error parsing: `lib/utils.ts` `parseError` / `extractErrorMessage` expecting backend `{ error: { type, message } }` style payloads.

---

## Auth flow

1. `LoginPage` saves key → probes with a real API call (e.g. credentials list)
2. `App` treats presence of stored key as logged-in
3. Logout clears storage
4. There is **no global axios 401 → force logout** today; failed calls surface via toast/UI

Do not store upstream Kiro tokens in the browser — only admin key.

---

## React Query

Provider defaults in `main.tsx` (short staleTime, no refetch on focus by default).

Domain hooks:

| Hook module | Domain | Typical refresh |
|-------------|--------|-----------------|
| `use-credentials.ts` | credentials + related mutations | ~30s poll |
| `use-client-keys.ts` | client keys | ~30s |
| `use-groups.ts` | groups | ~15s |
| `use-model-mappings.ts` | request-time model rewrite table | staleTime ~5s |
| `use-stats.ts` | overview / series / breakdowns | ~30s + keepPreviousData |
| `use-traces.ts` | traces | ~30s when enabled |
| `use-update-check.ts` | binary/image update | on demand |

### 测试响应 / 模型映射 UI

- Pin test client: `api/credentials.ts` `testCredentialResponse(id, { model? })` timeout **100000** (server ~90s).
- Dialog: `credential-response-test-dialog.tsx`; entry from `credential-card` menu + dashboard batch「测试响应」.
- Model mappings: `api/model-mappings.ts` + topbar `ModelMappingsDialog`（与「可用模型」不同入口）。

Mutations should `invalidateQueries` for affected domains. Group rename/delete invalidates groups **and** credentials **and** client-keys (cascade).

Local UI state: React `useState` for dialogs, selection, filters.
Persisted UI prefs: `storage.ts` (`credentialView`, page size, api key).

---

### Credential governance queries

Governance UI lives in `types/governance.ts`, `api/governance.ts`, `hooks/use-governance.ts`, and `credential-governance-page.tsx`.

- Queries: `['credentials-trash']`, `['credentialHygieneConfig']`, `['import-batches']`, and `['import-batches', batchId]`.
- Hygiene reports must read `credentialId`/`label` and calculate an absent `acted` count from `quarantined + purged` for compatibility.
- Restore/purge/real hygiene/batch disposal must invalidate affected credentials, trash, and batches. Topbar refresh must include governance keys.
- A hygiene confirmation and its request body must use the same explicit `dryRun` value; an empty run request intentionally delegates to server configuration and is not valid when the UI confirms a specific mode.
- Main-list bulk ordinary delete may target only `disabled && (lifecycle ?? 'active') === 'active'`; recycle / unknown-lifecycle entries stay for governance restore or purge.
- `404`/`501` can mean an older backend lacks the governance route; do not label real 5xx/network incidents as “API not deployed”.
- Permanent delete and real hygiene/batch operations need the shared confirmation dialog; `purge` applies to recycle entries, while P0 test-result delete is an explicitly confirmed ordinary delete.

Full endpoint and payload matrix: [backend credential governance](../backend/credential-governance.md).

---

## Types

`types/api.ts` is the frontend contract mirror of admin DTOs. When backend admin JSON changes:

1. Update Rust types in `src/admin/types.rs` (or related)
2. Update `admin-ui/src/types/api.ts`
3. Adjust hooks/components

Keep camelCase field names aligned with serde rename on the backend.

---

## Anti-patterns

- Fetching with raw admin key in query strings
- Duplicating list endpoints without shared query keys
- Ignoring mutation invalidation (stale credential cards)
- Using EventSource for batch-import POST streams
