# Credential Governance

> Cross-layer account-governance contract: `src/admin/credential_governance.rs`, `src/admin/import_batches.rs`, `src/admin/service.rs`, `src/kiro/token_manager.rs`, and `admin-ui/src/{api,hooks,components}/`.

## Scenario: Lifecycle, hygiene, and import batches

### 1. Scope / Trigger

This contract applies whenever an Admin API change can quarantine, restore, purge, test, re-login, or batch-dispose upstream credentials.

The purpose is to keep a bad upstream account out of scheduling without silently losing the recovery window or exposing tokens. It adds cross-layer lifecycle fields, scheduled hygiene, and durable import-batch summaries while preserving the existing JSON files and `MultiTokenManager` ownership.

### 2. Signatures

Admin routes are authenticated under `/api/admin`:

```text
GET  /credentials/trash
POST /credentials/{id}/quarantine
POST /credentials/{id}/restore
DELETE /credentials/{id}/purge

GET  /config/credential-hygiene
PUT  /config/credential-hygiene
POST /credentials/hygiene/run

GET  /credentials/import-batches
GET  /credentials/import-batches/{batchId}
POST /credentials/import-batches/{batchId}/dispose
POST /credentials/batch-import              # SSE; every item/summary has batchId
```

Manager/service ownership:

```rust
MultiTokenManager::quarantine_credential(id, lifecycle, reason, retention_days)
MultiTokenManager::restore_credential(id)
MultiTokenManager::purge_credential(id) // quarantine/trash only
AdminService::run_credential_hygiene(HygieneRunRequest)
AdminService::dispose_import_batch(batch_id, BatchDisposeRequest)
```

### 3. Contracts

#### Lifecycle and persistence

`KiroCredentials` persists these backward-compatible fields (all `serde(default)`):

```text
lifecycle: active | quarantine | trash | unknown
quarantinedAt?: RFC3339
purgeAfter?: RFC3339
quarantineReason?: string
importBatchId?: UUID
```

- Missing legacy `lifecycle` deserializes as `active`.
- Unknown serialized lifecycle values deserialize as `unknown`, which is **not schedulable**.
- Any non-`active` lifecycle must also be disabled on load. Scheduling, model discovery, balance/refresh fallbacks, `switch_to_next`, and self-heal must require `lifecycle.is_schedulable()`.
- `import_batches.json` stores only batch metadata: `batchId`, optional `label`, timestamps, status, and count fields. Credential details derive from `credentials.json`; no token/secret is written into batch metadata or audit records.
- `ImportBatchManager` serializes same-process snapshot/write/replace operations. It writes a unique same-directory tmp and replaces through a recoverable `.bak` path on platforms where rename cannot overwrite; startup restores a backup if the target is absent. This is **not** a cross-process lock guarantee.

#### Probe classification and P0 response

`POST /credentials/{id}/test` returns the existing probe fields plus:

```json
{
  "disposition": "deleteCandidate",
  "reasonCode": "suspended",
  "reasonLabel": "账号被上游暂时封禁"
}
```

`ProbeDisposition` is `keep | deleteCandidate | disableCandidate | cooldown | environmentError | unknown`.

- Suspended and invalid refresh-token signals are deletion candidates for an **explicitly confirmed P0 action**.
- Quota is disable candidate.
- 429, timeout, network/proxy, and 5xx are not automatic delete candidates.

#### Hygiene configuration and report

`GET|PUT /config/credential-hygiene` uses camelCase:

```json
{
  "enabled": false,
  "dryRun": true,
  "intervalSecs": 3600,
  "retentionDays": 7,
  "maxActionsPerRun": 50,
  "minAvailable": 1,
  "autoQuarantineSuspended": true,
  "autoQuarantineInvalidRefreshToken": false
}
```

`PUT` is a partial patch; it validates the merged config then persists the matching flat `Config` fields. The scheduler reads the in-memory hygiene config on every iteration, so UI changes take effect without restart.

`POST /credentials/hygiene/run` accepts optional `{ "dryRun": boolean }` and returns:

```json
{
  "dryRun": true,
  "enabled": true,
  "scanned": 12,
  "quarantined": 2,
  "purged": 1,
  "skipped": 3,
  "stoppedReason": "max_actions",
  "actions": [{
    "credentialId": 7,
    "label": "#7 (masked@example.com)",
    "action": "quarantine",
    "reasonCode": "suspended",
    "dryRun": true,
    "success": true,
    "at": "RFC3339"
  }]
}
```

The UI may compute `acted = quarantined + purged`; it must prefer backend `credentialId`/`label` over obsolete `id`/`email` aliases.

#### Import batch API

A batch import creates a UUID. SSE item events and the final summary include `batchId`; successfully stored credentials receive the same `importBatchId`.

```json
{
  "batchId": "uuid",
  "label": "optional string",
  "createdAt": "RFC3339",
  "status": "completed | partial | failed | cancelled",
  "successCount": 4,
  "duplicateCount": 1,
  "failedCount": 0,
  "rolledBackCount": 0,
  "totalCount": 5
}
```

`POST .../dispose` accepts `{ "action": "delete|disable|restore|purge", "ids": [1, 2] }`; omitted `ids` targets the whole batch.

### 4. Validation & Error Matrix

| Condition | Result |
|---|---|
| `set_disabled(false)` or reset/relogin/force-refresh on quarantine/trash/unknown | 400; require explicit restore first; do not partially write token or health state |
| `DELETE /credentials/{id}/purge` on active | 400; use ordinary delete or quarantine first |
| purge on quarantine/trash | manager removes credential and cascades balance/trace cleanup |
| restore on active+Manual-disabled batch member | enable it using `set_disabled(false)` |
| restore on active+system-disabled batch member | per-item batch error; preserve the system `disabled_reason` and do not enable |
| repeated `set_disabled(true)` on a system-disabled member | retain its system reason; write `Manual` only when manually disabling an enabled / unclassified member |
| restore on quarantine/trash batch member | use `restore_credential` |
| batch ID not in `import_batches.json` | 404 `ResourceNotFound` |
| invalid hygiene interval/retention/action limits | 400 `InvalidCredential` |
| empty hygiene patch | 400 |
| hygiene disabled scheduler | skipped; no mutation |
| `dryRun=true` | report/audit only; no lifecycle or credential mutation |
| Manual-disabled item | never automatically quarantine or purge |
| expired recycle item | purge is allowed and does not consume an availability safety check because it was already unschedulable |
| Suspended/invalid refresh already disabled account | hygiene may quarantine according to config even when `available=0`; this action does not reduce available capacity |
| upstream details | public response is sanitized; audit labels contain only ID/optional email, never token/secret |

### 5. Good / Base / Bad Cases

- **Good:** A `Suspended` account is disabled, hygiene dry-run predicts a trash action, then real run stores lifecycle + `purgeAfter`; it cannot be selected until `restore`.
- **Base:** An account has an unknown persisted lifecycle from a future build. It loads as `unknown`, remains disabled/unschedulable, and requires an explicit operator repair.
- **Bad:** Calling `reset_and_enable`, Social/IdC re-login, file token reload, or force-refresh on a trash credential and clearing `disabled` while keeping recycle fields. This creates a half-restored credential and is forbidden.

### 6. Tests Required

Colocate Rust tests with implementation:

- classifier matrix: suspended/invalid-grant/quota/429/timeout/network/5xx/unknown;
- old credentials JSON defaults to `active`; unknown lifecycle is unschedulable;
- quarantine → reset/set-disabled(false) rejection → restore → purge roundtrip;
- active purge rejection and trash purge success;
- Social and IdC re-login reject trash before token mutation;
- file token reload and force refresh keep non-active entries disabled;
- hygiene defaults, Manual protection, dry-run no mutation, max actions, hot retention, and `available=0` suspended quarantine;
- batch missing ID is 404; batch disable then restore enables Manual-disabled entries, preserves system-disabled entries, and purge refuses active entries.
- import batch concurrent start/finalize reloads retain every batch and final status; overwrite leaves valid JSON with no tmp/bak residue.

Frontend verification is `cd admin-ui && bun run build`, then manual API exercise. Mutations must invalidate `['credentials']`, `['credentials-trash']`, `['credentialHygieneConfig']`, and/or `['import-batches']` as appropriate.

### 7. Wrong vs Correct

#### Wrong

```rust
// Deletes a live account through the recycle-bin endpoint.
pub fn purge_credential(&self, id: u64) -> Result<(), AdminServiceError> {
    self.delete_credential(id)
}
```

#### Correct

```rust
// Lifecycle is the irreversible-operation gate; ordinary delete remains explicit.
self.token_manager
    .purge_credential(id)
    .map_err(|e| self.classify_error(e, id))?;
```

#### Wrong

```rust
entry.reset_health(); // makes a trash entry enabled during relogin
entry.credentials.refresh_token = Some(new_token);
```

#### Correct

```rust
if !entry.credentials.lifecycle.is_schedulable() {
    anyhow::bail!("请先调用 restore 恢复后再重新登录");
}
// Only then update token and reset health.
```
