# Backend Spec Index

> Rust backend of **kiro-rs** under `src/`. Axum 0.8 + Tokio + reqwest + rusqlite.

---

## Guidelines

| Guide | Description |
|-------|-------------|
| [Directory Structure](./directory-structure.md) | Module tree, ownership, where new code goes |
| [Persistence](./persistence-guidelines.md) | JSON files, SQLite traces, in-memory aggregators |
| [Error Handling](./error-handling.md) | Typed errors, HTTP mapping, retry classification |
| [Logging](./logging-guidelines.md) | tracing levels, secrets, structured fields |
| [Quality](./quality-guidelines.md) | Style, tests, forbidden patterns |
| [Anthropic Layer](./anthropic-layer.md) | Compatible API, conversion, SSE |
| [Credential Scheduling](./credential-scheduling.md) | Pool, LB, failover, self-heal, pin test |
| [Credential Governance](./credential-governance.md) | Lifecycle, recycle bin, hygiene, import batches |
| [Model Mapping](./model-mapping.md) | Request-time source→target rewrite (empty default) |

---

## Stack facts (do not reinvent)

- Edition: Rust 2024 (`Cargo.toml`)
- HTTP: Axum routers composed in `main` / `anthropic::router` / `admin::router`
- Concurrency: `parking_lot` for sync locks; `tokio` for async
- Secrets compare: `subtle` constant-time (`src/common/auth.rs`, client keys, admin key)
- TLS: `TlsBackend` rustls | native-tls via config
- Features: default `native-tls`; Docker musl builds often `--no-default-features`

---

## Verification

```bash
# After admin-ui changes that must ship in binary, build frontend first:
# cd admin-ui && bun install && bun run build && cd ..

cargo test
cargo build --release --locked
```

Prefer unit tests colocated in `#[cfg(test)] mod tests` (widely used under `src/`).
