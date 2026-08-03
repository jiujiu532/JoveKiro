# Thinking Guides

> Expand thinking before coding. Project-specific triggers for **kiro-rs**.

---

## Available guides

| Guide | When |
|-------|------|
| [Code Reuse](./code-reuse-thinking-guide.md) | Repeated patterns, new helpers, shared constants |
| [Cross-Layer](./cross-layer-thinking-guide.md) | Features spanning API ↔ kiro ↔ admin ↔ UI |

---

## Project-specific triggers

### Before changing scheduling / auth

- [ ] Does this affect **entry** keys, **upstream** credentials, or both?
- [ ] Is group isolation still enforced end-to-end?
- [ ] Will self-heal or suspended detection interact badly?
- [ ] Are trace outcomes and usage records still correct?

→ Cross-layer guide + `backend/credential-scheduling.md` + `backend/anthropic-layer.md`

### Before changing protocol conversion

- [ ] Anthropic, OpenAI Chat, Responses, and `/cc/v1` — which surfaces break?
- [ ] Stream vs non-stream paths both covered?
- [ ] Tool pairing / Claude Code tool mode still valid?

→ `backend/anthropic-layer.md`

### Before changing Admin UI + API together

- [ ] `types/api.ts` and Rust DTOs still match?
- [ ] Query keys invalidated?
- [ ] Embed path `/admin/` still works after Vite base?

→ `frontend/*` + cross-layer guide

### Before changing config fields

- [ ] `serde(default)` for backward compatibility?
- [ ] Admin GET/PUT surface needed?
- [ ] Documented in README only if user-facing — specs describe code truth

---

## Pre-modification rule

Search before changing shared strings, magic numbers, or outcome labels:

```bash
rg -n "symbol_or_string" src admin-ui/src
```

---

## AI review false positives (local)

- Treating `client_api_keys.json` plaintext storage as an accidental bug — it is intentional for this proxy design (still a deployment risk, not a random mistake).
- Flagging open CORS as “forgot security” — currently deliberate for public API clients; changing it is a product decision.
- Demanding Docker-based verification when environment forbids Docker.
