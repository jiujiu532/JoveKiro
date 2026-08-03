# Backend Directory Structure

---

## Layout

```
src/
├── main.rs                 # binary entry, wiring only
├── token.rs                # count_tokens heuristics / external API
├── http_client.rs          # ProxyConfig + reqwest client builder
├── image_resize.rs         # inbound image shrink for AWS limits
├── model/                  # Config, Args, CustomModel registry
├── common/auth.rs          # extract_api_key, constant_time_eq
├── anthropic/              # public compatible API surface
├── kiro/                   # upstream Kiro/AWS Q client
│   ├── provider.rs
│   ├── token_manager.rs
│   ├── endpoint/{ide,cli}.rs
│   ├── auth/{social,idc}.rs
│   ├── parser/             # AWS event-stream
│   └── model/              # DTOs: credentials, events, requests
├── admin/                  # /api/admin control plane
│   ├── service.rs, handlers.rs, router.rs, middleware.rs
│   ├── client_keys.rs, groups.rs, proxy_pool.rs
│   ├── usage_stats.rs, trace_db.rs, binary_update.rs
└── admin_ui/               # rust-embed static server for SPA
```

There is **no** `src/lib.rs`. Do not restructure into a workspace unless product direction changes.

---

## Where new code goes

| Change | Put it in |
|--------|-----------|
| New public HTTP route for clients | `anthropic/router.rs` + handler module |
| OpenAI/Anthropic shape mapping | `anthropic/converter.rs`, `openai.rs`, `responses.rs`, `stream.rs` |
| Upstream URL/header/body differences | `kiro/endpoint/*` implementing `KiroEndpoint` |
| Credential selection / refresh / disable | `kiro/token_manager.rs` (extend carefully) |
| Admin REST endpoint | `admin/router.rs` + `handlers.rs` + logic in `service.rs` or a manager module |
| Config field | `model/config.rs` with `serde(default)` for back-compat |
| Shared auth header parsing | `common/auth.rs` only |

---

## Naming

- Modules: `snake_case` files matching responsibility (`token_manager.rs`, `cache_metering.rs`)
- Public config JSON: **camelCase** via `#[serde(rename_all = "camelCase")]` on `Config`, `KiroCredentials`, admin DTOs
- Rust fields: `snake_case` in structs; serde rename at boundary
- Endpoint trait methods: short verbs (`api_url`, `decorate_api`, `is_account_suspended`)

---

## Patterns already established

1. **Router factory functions**  
   `create_router_with_shared_provider`, `create_admin_router`, `create_admin_ui_router` — return `Router`, take shared state.

2. **Manager + JSON path**  
   `ClientKeyManager`, `GroupManager`, `ProxyPoolManager`, `MultiTokenManager` own path + `RwLock`/`Mutex` + load/save.

3. **Endpoint registry**  
   `HashMap<String, Arc<dyn KiroEndpoint>>` registered at startup; credential `endpoint` field selects implementation.

4. **AppState / AdminState**  
   Cloneable Axum state bags; extend with builder-style `with_*` when optional components exist.

---

## Anti-patterns

- Adding business logic in `main.rs` beyond wiring
- Calling Anthropic client types from deep inside `kiro/parser`
- Bypassing managers to rewrite `credentials.json` from handlers
- New global statics without following existing `OnceLock`/init patterns (`token::init_config`, `custom_models::init`)
- Creating a second HTTP framework alongside Axum

---

## Reference modules (good structural examples)

- Endpoint trait split: `src/kiro/endpoint/mod.rs`, `ide.rs`, `cli.rs`
- Thin admin router surface: `src/admin/router.rs`
- Shared auth: `src/common/auth.rs`
