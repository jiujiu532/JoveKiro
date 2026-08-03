# Project Spec Index — kiro-rs

> Coding guidance for agents working in this repository. Specs describe **what the code actually does today**, not aspirational redesigns.

---

## Project

| Field | Value |
|-------|-------|
| Package | `kiro-rs` (`Cargo.toml` version, currently 0.7.x) |
| Kind | Single Rust binary + embedded React Admin UI |
| Role | Anthropic Messages / OpenAI Chat Completions & Responses compatible proxy over **Kiro / Amazon Q** account pools |
| Default ports | Config struct default `8080`; Docker/auto-init often `8990` |

---

## Spec Map

| Area | Path | Use when |
|------|------|----------|
| [Architecture](./architecture.md) | whole system | touching request path, storage, or layer boundaries |
| [Backend](./backend/index.md) | `src/**` | any Rust change |
| [Frontend](./frontend/index.md) | `admin-ui/**` | Admin UI change |
| [Guides](./guides/index.md) | cross-cutting | reuse / multi-layer features |

---

## Runtime Layers (ownership)

```
Client SDKs / Claude Code / Codex
        │
        ▼
src/anthropic/     # inbound API surface + protocol conversion + SSE
        │
        ▼
src/kiro/          # upstream client, credential pool, event-stream parse
        │
        ▼
AWS q.{region}.amazonaws.com  (Kiro IDE/CLI protocol)

src/admin/         # control plane REST (/api/admin)
src/admin_ui/      # rust-embed of admin-ui/dist at /admin
admin-ui/          # React SPA (build → embed)
src/model/         # Config, CLI args, custom models
src/common/        # shared auth helpers
```

Do **not** invent new top-level crates or microservices. This is one process.

---

## Non-goals for specs

- Do not document Docker install or local container workflows as required verification (project policy may forbid Docker on some machines). Prefer `cargo test` / binary runs.
- Do not treat this as an official Anthropic or AWS product integration guide.
