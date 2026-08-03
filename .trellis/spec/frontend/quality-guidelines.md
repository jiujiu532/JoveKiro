# Frontend Quality Guidelines

---

## UX patterns in this app

- **Toast**: sonner via `components/ui/sonner.tsx`
- **Confirm destructive actions**: `ConfirmProvider` / confirm dialog
- **Dense ops UI**: cards + list toggle, rect-select multi-select, batch toolbars
- **Theme**: CSS variables, optional dark class on `documentElement` (dark mode may not persist — match existing behavior unless task is to persist it)
- **Visual language**: glass topbar, compact controls; reuse `ui/*` rather than one-off button CSS

---

## Feature completeness expectations

Admin is an operator console. New control-plane features usually need:

1. Backend route + service method  
2. `types/api.ts` + `api/*.ts`  
3. Hook mutation/query  
4. UI entry (page, dialog, or `topbar-tools`)  
5. Error toast via `parseError`

---

## Testing

Frontend currently has **little/no automated test suite** in-repo. Verification is:

- `bun run build` (typecheck + Vite build)
- Manual UI exercise against a running backend

Do not claim full E2E coverage exists.

---

## Pitfalls

| Pitfall | Mitigation |
|---------|------------|
| Asset 404 under `/admin/` | Keep Vite `base: '/admin/'` |
| CORS / cookie assumptions | API is header key based, not cookie session |
| Port mismatch in dev | Vite proxies to 8080; binary may listen 8990 |
| Showing raw secrets after rotate | Client keys: show plaintext once on create/rotate only |
| Heavy “show all credentials” | Pagination exists — be careful with unbounded render |
| Google Fonts offline | Fonts may fail offline; UI should remain usable |

---

## Build checklist

- [ ] `bun run build` succeeds  
- [ ] Types updated for API changes  
- [ ] Query invalidation correct  
- [ ] Dialogs close + lists refresh after mutations  
- [ ] If shipping binary: frontend dist present before `cargo build`
