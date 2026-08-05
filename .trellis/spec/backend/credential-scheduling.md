# Credential Scheduling

> Core: `src/kiro/token_manager.rs` + `src/kiro/provider.rs`
> Model: `src/kiro/model/credentials.rs`

---

## Concepts

| Concept | Meaning |
|---------|---------|
| `KiroCredentials` | Upstream account (OAuth / API key) |
| `MultiTokenManager` | Pool, refresh, select, disable, self-heal, model cache |
| `CallContext` | Bound `{id, credentials, token}` for one attempt |
| `ClientKey.group` | Optional inbound isolation tag |
| `KiroCredentials.groups` | Which groups this account belongs to |

Entry keys never replace upstream tokens.

---

## Selection (`acquire_context`)

Filter available entries:

1. Not disabled
2. `lifecycle.is_schedulable()` (`active` only; unknown/recycle entries are excluded)
3. Not in throttle cooldown (`throttled_until`)
4. Group match (`group_matches`)
5. Model support (cache: prefer confirmed; skip unsupported)
6. Opus / subscription gates where applicable

Then:

| `load_balancing_mode` | Behavior |
|-----------------------|----------|
| `priority` (default) | Sticky `current_id` when valid; else lowest priority number |
| `balanced` | Least-used by success_count (then priority); no sticky current for display |

Runtime config via Admin `GET|PUT /config/load-balancing`.

---

### Account governance lifecycle

Lifecycle is a second scheduling gate in addition to `disabled`: `active` is schedulable; `quarantine`, `trash`, and unknown persisted values are not. Only `restore_credential` may transition a recycle entry back to active.

Do not use reset, token reload, force refresh, Social/IdC re-login, or manual enable as a covert restore path. Those operations must reject a non-active entry before mutating token or health state. `purge_credential` is recycle-only; explicit active-account removal uses ordinary delete.

See [Credential Governance](./credential-governance.md) for Admin API, hygiene, batch, persistence, and complete error/test contracts.

---

## Token refresh

`refresh_token` branches:

1. API key credentials — no refresh
2. `external_idp` — IdP token endpoint (host allowlist)
3. IdC / builder-id / iam — OIDC token URL
4. Social — Kiro desktop auth refresh URL

Expiry: treat as expired ~5 minutes early. Use refresh locks to avoid stampedes.
`invalid_grant`: try file reload (IDE rotation), else disable as invalid refresh token.
IdC relogin must replace client_id/secret bundle together (0.7.4 fix).

---

## Failure reporting

Prefer `report_*_for_request` variants that understand model/group scope:

| Report | Typical cause | Effect |
|--------|---------------|--------|
| `report_failure*` | generic failures | consecutive count → disable TooManyFailures at 3 |
| `report_quota_exhausted*` | 402 / monthly limit | QuotaExceeded disable |
| `report_suspended*` | 403 suspended+locked phrasing | Suspended, no self-heal |
| `report_refresh_failure` | refresh errors | disable after threshold |
| `report_refresh_token_invalid` | invalid_grant | immediate disable |
| `report_account_throttled*` | account 429 | temporary cooldown |
| `report_success*` | success | clear consecutive failure / heal streak for model |

---

## Self-heal

Triggered when **no available credential** remains for the request scope.

- Only restores `TooManyFailures`
- Gated by `selfHealEnabled`, `selfHealMinIntervalSecs`, `selfHealMaxConsecutiveRounds`
- State persisted on credential fields (`self_heal_*`)
- Config: `/api/admin/config/self-heal`

**Acquire budget after heal**: entry `available==0` may set `max_attempts=1`; if `try_self_heal` revives accounts, **recompute** via `acquire_max_attempts` (group-scoped available count). Do not keep the pre-heal budget of 1.

Do not “simplify” by wiping all disabled flags on a timer.

---

## Retry policy & endpoint fallback

- `RetryMode` / `RetryPolicy` (config + Admin `GET|PUT /config/retry-policy`): validate → 400, persist IO → 500.
- Acquire attempt cap: roughly `available * 3` with hard ceiling (e.g. 6); Failover ordinary 429 does **not** switch credential by default (account throttle path still cooldown).
- `ide` ↔ `runtime`/`cli` `fallback_chain` on endpoint selection when primary shape fails (see provider + endpoint modules).
- MCP path: call `report_rate_limited` only when cooldown `> Duration::ZERO`.

---

## Pin credential test（测试响应）

- API: `POST /api/admin/credentials/{id}/test` with optional `{ model }`
- Provider: `test_credential_response` / `acquire_context_for_id` — pin one credential, ~90s timeout, origin `AI_EDITOR`
- Response (camelCase): `success`, `latencyMs`, `httpStatus?`, `endpoint?`, `responseSnippet?`, `error?`
- Admin UI: credential card + batch menu「测试响应」→ `CredentialResponseTestDialog` (sequential pin tests)

---

## Model discovery

- Per-credential cache with TTL (`modelCacheTtlSecs`)
- Background warmer from manager
- Routing prefers accounts that list the requested model
- `/v1/models` merges group-visible upstream catalogs
- Unknown but well-formed model IDs may pass through to upstream

Invalidate caches when credentials/proxy change (follow existing mutators).

---

## Endpoints

`KiroEndpoint` trait (`src/kiro/endpoint/mod.rs`):

- `ide` — `generateAssistantResponse` on `q.{region}.amazonaws.com`
- `cli` — CLI-shaped headers/targets

Classifiers (`is_account_suspended`, `is_account_throttled`, …) live with defaults + tests — extend there first.

---

## Admin operations (do not fork)

Credential CRUD, batch import (SSE), social/IdC login & relogin, force refresh, balance, overage, export — go through `AdminService` (`src/admin/service.rs`) and routes in `admin/router.rs`.

---

## Anti-patterns

- Selecting credentials while ignoring Key group
- Permanent disable on transient network errors
- Self-healing Suspended accounts
- Refreshing API-key credentials
- Duplicating LB logic in anthropic handlers

---

## Reference tests

Self-heal and balanced selection tests live in `token_manager.rs` `mod tests`.
Classifier tests: `endpoint/mod.rs`.
