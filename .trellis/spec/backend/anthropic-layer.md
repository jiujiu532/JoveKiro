# Anthropic / OpenAI Compatible Layer

> Module root: `src/anthropic/`

---

## Responsibility

Own **inbound** HTTP compatibility and **outbound** translation to Kiro request/response shapes. Do not call AWS URLs directly from here — go through `KiroProvider`.

---

## Routes

Defined in `router.rs`:

| Method | Path | Handler |
|--------|------|---------|
| GET | `/v1/models` | `get_models` |
| POST | `/v1/messages` | `post_messages` |
| POST | `/v1/messages/count_tokens` | `count_tokens` |
| POST | `/v1/chat/completions` | `post_chat_completions` |
| POST | `/v1/responses` | `post_responses` |
| POST | `/cc/v1/messages` | `post_messages_cc` |
| POST | `/cc/v1/messages/count_tokens` | `count_tokens` |

`/cc/v1` stream waits for `contextUsageEvent` before `message_start` so `input_tokens` is accurate.

---

## Auth middleware

`middleware::auth_middleware`:

- Extract key via `common::auth::extract_api_key` (`x-api-key` or `Bearer`)
- Verify with `ClientKeyManager` (full-string match, no forced `sk-` prefix)
- Inject `KeyContext { key_id, group, key_source }` into request extensions
- Downstream handlers **must** honor `group` when calling provider

System key id=0 is synced from `config.apiKey` at startup — do not invent a second auth path for config apiKey.

---

## Conversion pipeline

1. **In**: `MessagesRequest` (`types.rs`)
2. **Model mapping (request-time)**: `apply_model_mapping` in `post_messages` / `post_messages_cc`  
   - Uses shared `AppState.model_mappings` (`ModelMappingManager`)  
   - Source names are **not** listed in `/v1/models`  
   - Distinct from `custom_models` / converter `map_model`  
   - Details: [model-mapping.md](./model-mapping.md)
3. **Map**: `converter::convert_request_with_mode`  
   - model map / custom models / passthrough  
   - tool pairing, name shortening, Claude Code tool compatibility (`ToolCompatibilityMode`)  
   - images via `image_resize`  
   - thinking / effort → optional additional fields  
4. **Call**: `KiroProvider` with serialized body + group  
5. **Out stream**: `stream.rs` maps Kiro events → Anthropic SSE  
6. **OpenAI**: `openai.rs` / `responses.rs` translate to/from Anthropic shapes then call `post_messages` (mapping already applied there); often force non-stream upstream then synthesize client SSE

---

## Special paths

| Feature | Module |
|---------|--------|
| Pure web_search tool | `websearch.rs` → MCP |
| Mixed tools + web_search | `websearch_loop.rs` agentic loop |
| Prompt cache stats | `cache_metering.rs` (local simulation, not true upstream Anthropic cache) |
| Token count | `handlers::count_tokens` + `src/token.rs` |

---

## AppState fields

When adding cross-cutting request features, extend `AppState` and the router factory argument list carefully (already many optional `Arc` deps). Prefer optional components that degrade gracefully (like missing `trace_store`).

---

## Anti-patterns

- Implementing a second retry loop in handlers (provider already retries)
- Returning OpenAI errors in Anthropic shape (or reverse) without adapter
- Assuming OpenAI `stream:true` is live upstream SSE
- Ignoring `KeyContext.group` when calling provider
- Treating cache_metering as real Bedrock prompt cache

---

## Reference

- `src/anthropic/router.rs`, `handlers.rs`, `converter.rs`, `stream.rs`
- `src/anthropic/middleware.rs` — `AppState`, `KeyContext`
- `src/main.rs` — wiring shared provider into router
