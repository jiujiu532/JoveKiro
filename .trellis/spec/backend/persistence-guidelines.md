# Persistence Guidelines

> This project is **not** an ORM/migration-heavy app. State is mostly JSON (+ one SQLite for traces).

The template name “database” does not match reality; use this file for all durable state rules.

---

## Storage inventory

All paths are relative to the credentials directory (`MultiTokenManager::cache_dir()`), except config which has its own path.

| Artifact | Module | Notes |
|----------|--------|-------|
| `config.json` | `src/model/config.rs` | Service config; runtime partial updates must be serialized (`config_write_lock`) |
| `credentials.json` | `src/kiro/model/credentials.rs` | Single object or array; multi-format writes back array |
| `client_api_keys.json` | `src/admin/client_keys.rs` | **Plaintext** keys by design |
| `groups.json` | `src/admin/groups.rs` | First-class group registry |
| `model_mappings.json` | `src/admin/model_mapping.rs` | Request-time model rewrite; **empty default** (no seed) |
| `proxy_pool.json` | `src/admin/proxy_pool.rs` | Proxy entries + health |
| `kiro_stats.json` | `token_manager` | Coarse success/fail counts; debounced |
| `usage_log.YYYY-MM-DD.jsonl` | `src/admin/usage_stats.rs` | Append-only request usage |
| `traces.db` | `src/admin/trace_db.rs` | SQLite WAL; optional; open failure is non-fatal for API |
| `cache_metering.json` | `src/anthropic/cache_metering.rs` | Simulated prompt-cache meter |

Runtime-only (not durable): account throttle `throttled_until`, some HTTP client caches.

---

## Rules

1. **Use manager APIs**  
   Add/update/delete credentials, keys, groups, proxies through existing methods so locks, validation, and cascade stay correct.

2. **Serde defaults for config evolution**  
   New `Config` fields: `#[serde(default)]` (and optional skip_serializing_if). Old `config.json` must still load. Pattern used heavily for `selfHeal*`, `suspendedDetectionEnabled`, etc.

3. **Atomic-ish JSON writes where present**  
   Prefer temp file + rename when following existing persist helpers; hold the documented locks (`persist_lock`, config write lock).

4. **SQLite is only for traces**  
   Do not introduce a second app database for credentials or keys without an explicit product decision. `rusqlite` is already pulled for traces.

5. **Secrets on disk**  
   Treat `data/` / config dir as sensitive. Never log full tokens. `KiroCredentials` Debug is redacted — keep it that way.

6. **Usage dual-write**  
   Request path records JSONL via `UsageRecorder` and updates in-memory `UsageAggregator`; client key counters update separately. Keep all three consistent when adding fields to `UsageRecord`.

7. **Retention**  
   `traceRetentionDays`, `usageLogRetentionDays` — cleanup already scheduled in `main`. New log types should plug into the same daily cleanup pattern.

---

## Anti-patterns

- Ad-hoc `std::fs::write("credentials.json")` from a handler
- Storing tokens in SQLite “for convenience”
- Hashing client keys without redesigning verify path (current design compares full plaintext)
- Forgetting to invalidate model cache when credentials/proxy change (token_manager already does this on several mutators — mirror that)

---

## Reference

- Load/save config: `Config::load` / `Config::save` in `src/model/config.rs`
- Credentials formats: `CredentialsConfig` in `src/kiro/model/credentials.rs`
- Trace store: `TraceStore::open` in `src/admin/trace_db.rs`
- Usage: `UsageRecorder` / `UsageAggregator` in `src/admin/usage_stats.rs`
