# Error Handling

---

## Layers of errors

| Layer | Representation | Files |
|-------|----------------|-------|
| Upstream typed | `UpstreamRateLimitError` (thiserror) | `src/kiro/error.rs` |
| Admin service | `AdminServiceError` enum → HTTP | `src/admin/error.rs` |
| Anthropic client API | `ErrorResponse` JSON + `StatusCode` | `src/anthropic/types.rs`, `handlers::map_provider_error` |
| Conversion | `ConversionError` | `src/anthropic/converter.rs` |
| Fallible ops | `anyhow::Result` inside services | widely |

---

## Client API mapping (`/v1`, `/cc/v1`)

`handlers::map_provider_error` conventions:

| Condition | HTTP | `error.type` |
|-----------|------|----------------|
| `UpstreamRateLimitError` | 429 + Retry-After | `rate_limit_error` |
| Context / input too long / client validation | 400 | `invalid_request_error` |
| Other upstream failures | 502 | `api_error` |
| Conversion / bad request params | 400 | invalid request shapes |
| Missing provider | 503 | service unavailable |

Do not return raw upstream HTML/bodies as client-facing success. Prefer classified messages.

Auth failures: middleware returns Anthropic-style authentication error (401).

---

## Admin API mapping

`AdminServiceError`:

| Variant | Status |
|---------|--------|
| `NotFound` | 404 |
| `InvalidCredential` | 400 |
| `RateLimited` | 429 |
| `UpstreamError` | 502 |
| `InternalError` | 500 |

Implement `IntoResponse` / `into_http_response` patterns already in `src/admin/error.rs`. Log upstream detail with `tracing::warn` without leaking secrets in the public message when messages are user-facing.

---

## Provider retry classification

`KiroProvider::call_api_with_retry` (and MCP variant) is the source of truth for failover:

| Upstream signal | Action |
|-----------------|--------|
| 2xx | success → `report_success*` |
| 400 | fail fast, no retry |
| Client protocol errors (even if 5xx-looking) | terminate to avoid retry storms |
| 402 / monthly quota / overage | disable credential (`QuotaExceeded`) |
| 401/403 auth | optional force-refresh once; may disable |
| 403 suspended phrases | `report_suspended*` — no self-heal |
| 429 account throttle | cooldown + optional credential switch |
| 429/408/5xx transient | retry with backoff; throttle uses longer delay |
| 524 gateway timeout | no retry |
| Network errors | retry without disabling credential |

Constants: `MAX_RETRIES_PER_CREDENTIAL = 3`, `MAX_TOTAL_RETRIES = 4` (budget is intentionally tight).  
Runtime `RetryPolicy` may refine mode; do not “fix” 429 with unbounded retries.  
Admin `set_retry_policy`: validation errors → **400**; persist failures → **500** (do not collapse both to 400).

When adding a new upstream failure class:

1. Detect in `KiroEndpoint` helpers or provider
2. Map to a `report_*` on `MultiTokenManager`
3. Record `TraceAttempt` outcome constants in `trace_db`
4. Add unit tests next to the detector (see `endpoint/mod.rs` tests)

---

## Self-heal interaction

Self-heal only revives `TooManyFailures` under config gates (`selfHealEnabled`, min interval, max consecutive rounds). **Never** auto-revive `Suspended` or invalid refresh tokens. See `credential-scheduling.md`.

---

## Anti-patterns

- Catch-all `unwrap()` on request paths
- Mapping every failure to 500
- Retrying client validation / tool schema errors
- Swallowing `invalid_grant` without disabling or prompting re-login
- Logging access_token / refresh_token / client_secret / full API keys

---

## Reference

- `src/anthropic/handlers.rs` — `map_provider_error`
- `src/kiro/provider.rs` — retry loop
- `src/admin/error.rs` — admin enum
- `src/kiro/error.rs` — rate limit type + tests
