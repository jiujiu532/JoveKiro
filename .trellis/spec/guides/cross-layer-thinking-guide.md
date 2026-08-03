# Cross-Layer Thinking Guide

> Most bugs in kiro-rs sit on **boundaries** between client protocol, pool scheduling, upstream Kiro, admin control plane, and Admin UI.

---

## Layer map

```
Admin UI (admin-ui)
    ↓ x-api-key
Admin API (src/admin) ──→ MultiTokenManager / files
                              ↑
Client SDK ─→ anthropic ─→ KiroProvider ─→ AWS Q
                 ↑                ↑
           ClientKeyManager   endpoints/parser
```

---

## Before implementing a cross-layer feature

### 1. Map the data flow

Write the path explicitly, e.g.:

```
UI form → POST /api/admin/credentials
  → AdminService::add_credential
  → MultiTokenManager::add_credential
  → credentials.json
  → later: acquire_context → provider call
```

or:

```
POST /v1/messages + sk-key
  → KeyContext.group
  → apply_model_mapping (optional source→target; not /v1/models)
  → convert_request
  → acquire_context(model, group)
  → stream events → SSE
  → UsageRecord + TraceStore
```

or:

```
Admin UI 模型映射 → PUT/POST /api/admin/model-mappings
  → ModelMappingManager → model_mappings.json
  → shared Arc with AppState
  → next client request rewrites model
```

### 2. Contracts at each hop

| Boundary | Contract location |
|----------|-------------------|
| UI ↔ Admin API | `admin-ui/src/types/api.ts` ↔ `src/admin/types.rs` |
| Client ↔ Anthropic API | `src/anthropic/types.rs` + handlers |
| Anthropic ↔ Kiro body | `converter.rs` ↔ `kiro/model/requests` |
| Provider ↔ Endpoint | `KiroEndpoint` trait |
| Pool ↔ Disk | manager persist methods |

### 3. Failure + observability

For each hop ask:

- What HTTP status does the **client** see?
- Is the credential disabled, throttled, or retried?
- Does a **trace attempt** row get written?
- Does **usage** record success/error?

---

## Common cross-layer mistakes here

### Mistake: forgetting group isolation

Adding a provider call without passing `KeyContext.group` leaks accounts across tenants/groups.

### Mistake: UI optimistic about admin-only static files

`/admin` HTML is public; only `/api/admin` is gated. Do not put secrets into frontend bundles.

### Mistake: dual stream semantics

OpenAI routes may synthesize SSE after full completion. Document and test client expectations; do not “fix” by assuming token streaming without reading `openai.rs` / `responses.rs`.

### Mistake: config field without default

Old deployments break on restart if serde cannot deserialize missing fields.

### Mistake: disable reason loss

Persisting `disabled=true` without `disabled_reason` confuses restart/self-heal behavior.

### Mistake: frontend type drift

Rust renamed a JSON field; UI still reads old camelCase → silent `undefined` in panels.

---

## Checklist

- [ ] Entry vs upstream credentials distinguished  
- [ ] Group/model filters applied on schedule path  
- [ ] Errors mapped per surface (Anthropic vs Admin)  
- [ ] Persist path uses managers  
- [ ] UI types + invalidation updated  
- [ ] Tests or build checks for touched mappers  

---

## Reference

- Architecture: `../architecture.md`
- Scheduling: `../backend/credential-scheduling.md`
- Anthropic layer: `../backend/anthropic-layer.md`
- Frontend API: `../frontend/api-and-state.md`
