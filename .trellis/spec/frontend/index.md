# Frontend Spec Index

> Admin UI package: `admin-ui/` (React 19 + Vite 8 + Tailwind 4 + TanStack Query 5).  
> Served at `/admin/` after embed into the Rust binary.

---

## Guidelines

| Guide | Description |
|-------|-------------|
| [Directory Structure](./directory-structure.md) | Folders, tabs, component placement |
| [API & State](./api-and-state.md) | Axios, React Query, auth storage |
| [Quality](./quality-guidelines.md) | UI patterns, pitfalls, build |

---

## Stack facts

- Package manager: **bun** (`bun.lock`)
- Path alias: `@/` → `admin-ui/src/`
- Vite `base: '/admin/'` — required for embed routing
- Dev proxy: `/api` → `http://localhost:8080` (note: runtime Docker often uses 8990; point proxy/config accordingly when testing)
- UI primitives: Radix-based components under `components/ui/`
- Charts: Recharts
- DnD: `@dnd-kit` on credentials dashboard

---

## Build & embed

```bash
cd admin-ui
bun install
bun run build    # tsc -b && vite build → admin-ui/dist
cd ..
cargo build --release --locked
```

Rust embed: `src/admin_ui/router.rs` (`#[folder = "admin-ui/dist"]`).  
Missing dist → runtime message to build frontend.

---

## Auth model

- Admin key stored in `localStorage` (`src/lib/storage.ts`)
- Sent as `x-api-key` on `/api/admin/*`
- Static SPA itself is not server-session protected; security is API-side
