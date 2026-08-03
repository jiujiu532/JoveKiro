# Frontend Directory Structure

---

## Layout

```
admin-ui/
├── package.json
├── vite.config.ts          # base /admin/, proxy, chunks
├── index.html
├── public/
└── src/
    ├── main.tsx            # QueryClientProvider
    ├── App.tsx             # auth gate + hash tabs
    ├── index.css           # Tailwind + theme tokens
    ├── api/                # one module per domain
    │   ├── credentials.ts  # largest: credentials, proxy, config, auth, update
    │   ├── client-keys.ts
    │   ├── groups.ts
    │   ├── stats.ts
    │   └── traces.ts
    ├── hooks/              # React Query wrappers + UI helpers
    ├── types/api.ts        # shared TS contracts
    ├── lib/storage.ts      # localStorage helpers
    ├── lib/utils.ts        # cn(), parseError, messages
    └── components/
        ├── *page*.tsx / dashboard.tsx / credential-card.tsx
        ├── *dialog*.tsx
        ├── charts/
        ├── topbar-tools.tsx
        └── ui/             # design-system primitives
```

---

## Navigation (not React Router)

Hash tabs in `App.tsx`:

| Hash | Component |
|------|-----------|
| `#/overview` | `OverviewPage` |
| `#/credentials` | `Dashboard` |
| `#/keys` | `ClientKeysPage` |
| `#/groups` | `GroupsPage` |
| `#/traces` | `TraceLogPage` |

Pages are **lazy**-loaded. Add a new primary view by extending `Tab` union, `TABS`, `readTabFromHash`, and lazy import — keep hash deep-link working.

---

## Where new UI goes

| Need | Location |
|------|----------|
| New Admin REST consumer | `api/<domain>.ts` + types in `types/api.ts` + hook |
| New top-level page | `components/*-page.tsx` + App tab |
| Credential-only dialog | `components/*-dialog.tsx` opened from dashboard/card |
| Reusable control | Prefer `components/ui/*` patterns (button, dialog, select) |
| Chart | `components/charts/*` + shared tooltip style |

---

## Naming

- Components: PascalCase files matching export (`client-keys-page.tsx` → `ClientKeysPage`)
- Hooks: `use-*.ts`
- API functions: verb-oriented (`listClientKeys`, `batchImportCredentials`)

---

## Anti-patterns

- Introducing Redux/Zustand for server data already in React Query
- Hardcoding API host instead of relative `/api/admin`
- Putting large business forms into `ui/` primitives
- Breaking `base: '/admin/'` (asset 404 when embedded)

---

## Note on file size

`dashboard.tsx`, `credential-card.tsx`, and `topbar-tools.tsx` are very large. Prefer extracting hooks/subcomponents **when your change already touches them** — avoid unrelated mega-refactors.
