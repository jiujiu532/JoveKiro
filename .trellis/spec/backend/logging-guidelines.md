# Logging Guidelines

---

## Framework

- **Library**: `tracing` + `tracing_subscriber` with `EnvFilter`
- **Init**: `src/main.rs` — default filter `info` if `RUST_LOG` unset
- **Style**: structured fields preferred (`tracing::warn!(error = %err, "…")`)

---

## Level usage (as practiced)

| Level | Use for |
|-------|---------|
| `error!` | Request path failures that surface as 5xx/502, missing critical deps, stream read failures |
| `warn!` | Classified upstream rejects, rate limits, conversion failures, non-fatal init (trace DB open fail, client key load fail) |
| `info!` | Startup milestones, Admin enabled, high-level request markers (`GET /v1/models`), web_search route decisions |
| `debug!` | Verbose bodies / internal details — **never put secrets here either**; request body logging already exists at debug in handlers — do not escalate to info |

Chinese message strings are common in this codebase for operator-facing logs; keep consistency with nearby code (Chinese or English both appear — match the file you edit).

---

## Secrets policy

**Never log**:

- `access_token`, `refresh_token`, `client_secret`, `kiro_api_key`, full client `sk-` keys, `adminApiKey`, proxy passwords

**Do log**:

- Credential `id`, optional `email`, `auth_method`, `priority`, endpoint name
- HTTP status, outcome labels, durations
- Error **types** and redacted messages

`main.rs` already selects “safe metadata only” when describing loaded credentials — preserve that habit.

---

## Request observability beyond logs

Prefer structured sinks for product analytics:

- **Traces**: `RequestTracer` / `TraceStore` (`traces.db`) with attempt outcomes
- **Usage**: `UsageRecordHook` → JSONL + aggregator

When adding a new failure mode, update outcome constants and ensure attempts are recorded, not only a log line.

---

## Anti-patterns

- `println!` / `eprintln!` in library modules
- Logging entire `KiroCredentials` via default Debug (custom Debug redacts — don't bypass with serde_json of secrets at info level)
- Spamming info on every stream event (use debug or metrics/traces)
- Empty catch blocks without at least a warn

---

## Reference

- Startup logging: `src/main.rs`
- Provider/handler warn/error patterns: `src/kiro/provider.rs`, `src/anthropic/handlers.rs`
- Admin upstream warn: `src/admin/error.rs`
