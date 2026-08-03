# System Architecture

> Source of truth for how pieces connect. Prefer this over inventing new layering.

---

## One-sentence model

**kiro-rs** is a self-hosted API gateway: clients speak Anthropic/OpenAI; the service translates to Kiro/Amazon Q, multiplexes many upstream credentials, and exposes an Admin control plane.

---

## Process composition

Entry: `src/main.rs` (binary only — **no `lib.rs`**).

Startup order (do not reorder casually):

1. Parse CLI (`src/model/arg.rs`: `--config`, `--credentials`)
2. `ensure_config_files` if missing
3. Load `Config` + `CredentialsConfig`
4. Optional `KIRO_API_KEY` → inject highest-priority API-key credential
5. Register endpoints (`IdeEndpoint`, `CliEndpoint`)
6. Build `MultiTokenManager` + `KiroProvider`
7. Init custom models, count_tokens config
8. Load `ClientKeyManager`, usage recorder/aggregator, `GroupManager`, `TraceStore`, `CacheMeter`
9. Mount anthropic router; if non-empty `adminApiKey`, nest `/api/admin` + `/admin`
10. Background: balance refresh, proxy health, auto-update, daily log/trace cleanup

Shared objects are `Arc`-wrapped and injected into both API and Admin paths.

---

## Primary request path

```
HTTP /v1|/cc/v1
  → anthropic::middleware::auth_middleware
       ClientKeyManager::verify_and_touch → KeyContext { key_id, group, key_source }
  → handlers / openai / responses
  → converter (Anthropic → Kiro body)  OR  openai/responses adapters
  → KiroProvider::call_api | call_api_stream | call_mcp
       MultiTokenManager::acquire_context(model, group)
       KiroEndpoint decorate + HTTP
  → EventStreamDecoder + stream.rs → Anthropic SSE/JSON
  → UsageRecordHook + RequestTracer
```

OpenAI Chat Completions / Responses **reuse** the Anthropic path internally; stream=true is often **synthetic SSE** after a full non-stream upstream call (`src/anthropic/openai.rs`, `responses.rs`). Do not assume true token-level upstream streaming on those routes.

---

## Control plane

| Mount | Module | Auth |
|-------|--------|------|
| `/v1/*`, `/cc/v1/*` | `src/anthropic` | Client keys / system `apiKey` via `ClientKeyManager` |
| `/api/admin/*` | `src/admin` | `adminApiKey` constant-time compare |
| `/admin/*` | `src/admin_ui` | Static SPA only (no server-side session); UI sends admin key on API calls |

Admin UI is **compile-time embedded** (`rust-embed` folder `admin-ui/dist`). Changing UI requires rebuild of frontend then Rust binary.

---

## Persistence model

Not a traditional multi-table app DB. Runtime state lives next to credentials:

| File | Owner |
|------|-------|
| `config.json` | `src/model/config.rs` |
| `credentials.json` | `src/kiro/model/credentials.rs` + token_manager |
| `client_api_keys.json` | `src/admin/client_keys.rs` |
| `groups.json` | `src/admin/groups.rs` |
| `proxy_pool.json` | `src/admin/proxy_pool.rs` |
| `kiro_stats.json` | token_manager coarse counters |
| `usage_log.YYYY-MM-DD.jsonl` | `src/admin/usage_stats.rs` |
| `traces.db` | `src/admin/trace_db.rs` (SQLite, rusqlite bundled) |
| `cache_metering.json` | `src/anthropic/cache_metering.rs` |

JSON writes often use lock + temp/rename patterns. Prefer existing manager APIs over ad-hoc `fs::write`.

---

## Boundary rules

1. **Entry keys ≠ upstream credentials**  
   `ClientKey` (`sk-…`) is inbound; `KiroCredentials` (OAuth / `ksk_*`) is outbound.

2. **Group isolation is strict**  
   Key with `group` only schedules credentials whose `groups` contain that name (`token_manager` `group_matches`).

3. **Protocol conversion stays in `anthropic/`**  
   Do not push Anthropic types deep into `kiro/` models except where already shared (request body strings, events).

4. **Upstream protocol stays in `kiro/`**  
   Endpoint URLs, User-Agent spoofing, profileArn injection, event-stream parsing belong here.

5. **Admin orchestration in `admin/service.rs`**  
   Handlers stay thin; business logic and upstream side-effects go through `AdminService` / managers.

---

## High-churn / high-risk modules

| Module | Why careful |
|--------|-------------|
| `src/kiro/token_manager.rs` | Pool selection, refresh, self-heal, model cache |
| `src/kiro/provider.rs` | Retry/failover classification |
| `src/anthropic/stream.rs` | Event mapping correctness for clients |
| `src/anthropic/converter.rs` | Tool pairing, model map, Claude Code tool compat |
| `src/admin/service.rs` | Login, import, update, balances |

Large files are intentional historical concentration — prefer targeted edits + unit tests in the same file's `mod tests` over speculative extractions unless the task is a deliberate split.
