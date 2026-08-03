# Code Reuse Thinking Guide

> Reduce duplication without premature abstraction. Prefer existing kiro-rs hubs.

---

## Search before you add

| Looking for | Search first |
|-------------|--------------|
| HTTP key extraction | `src/common/auth.rs` |
| Constant-time compare | `constant_time_eq` |
| reqwest client + proxy | `src/http_client.rs` |
| Config fields / defaults | `src/model/config.rs` |
| Model alias mapping | `converter::map_model`, `custom_models` |
| Upstream failure classification | `kiro/endpoint/mod.rs` defaults |
| Admin DTO shapes | `src/admin/types.rs` |
| Frontend error parse | `admin-ui/src/lib/utils.ts` |
| cn/class merge | `admin-ui/src/lib/utils.ts` |
| Confirm / dialog patterns | `components/ui/*` |

```bash
rg -n "function_or_field" src admin-ui/src
```

---

## Reuse hubs (prefer extending)

1. **`MultiTokenManager`** — all credential pool mutations and selection  
2. **`KiroProvider`** — upstream HTTP + retry  
3. **`KiroEndpoint` trait** — per-endpoint behavior instead of if/else on strings  
4. **`AdminService`** — admin-side orchestration  
5. **Anthropic handlers + converter + stream** — protocol work  
6. **React Query hooks** — server state  
7. **`components/ui`** — visual primitives  

---

## When duplication is OK

- Large modules already specialize stream vs non-stream paths — small repeated match arms can be clearer than a forced generic.  
- Frontend currently has multiple axios instances — consolidating is fine as a dedicated cleanup, not a drive-by in an unrelated feature.  
- Test helpers may duplicate setup for readability inside `mod tests`.

---

## Anti-patterns

- New “utils.rs” catch-all for unrelated helpers  
- Copy-pasting refresh logic outside `token_manager`  
- Second model map table in admin UI that diverges from backend  
- Re-implementing SSE framing instead of reusing stream/event types  
- Another proxy client builder ignoring `http_client::build_client`

---

## Constant / config changes

If you change a default (retry budget, cooldown, TTL, retention):

1. `rg` for the old value and related names  
2. Update `Config` defaults + Admin getters/setters if exposed  
3. Update tests that assert numbers  
4. Consider README only if operator-facing

---

## Decision rule

- **2 similar lines** → usually leave  
- **3+ copies with same bug risk** → extract next to the owning module (not a global util dump)  
- **Cross-layer same rule** → document in spec + one implementation owner
