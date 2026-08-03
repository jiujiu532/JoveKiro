# Backend Quality Guidelines

---

## Code standards (actual project norms)

1. **KISS / local patterns** — extend existing managers and routers; avoid new frameworks.
2. **Comments** — used for non-obvious WHY (failover budgets, self-heal, profileArn). Chinese comments are normal on core flows. Do not add narrating comments for obvious code.
3. **Serde boundaries** — camelCase JSON for config and admin DTOs; keep Rust idiomatic snake_case internally.
4. **Auth** — constant-time compares for secrets (`subtle`); extract keys only via `common::auth`.
5. **Config compatibility** — new fields need defaults so existing deployments keep working.
6. **Body limits** — anthropic and admin routers use 50MB for large batch imports / payloads; keep them aligned if changed.
7. **CORS** — currently very open on public API (`allow Any`). Do not “fix” by tightening without product decision.

---

## Testing

**Trusted style**: unit tests in the same file under `#[cfg(test)] mod tests`.

Examples of good coverage areas:

| Area | File |
|------|------|
| Model mapping / conversion | `src/anthropic/converter.rs` |
| Stream event mapping | `src/anthropic/stream.rs` |
| OpenAI adapters | `src/anthropic/openai.rs`, `responses.rs` |
| Rate limit / retry-after | `src/kiro/error.rs` |
| Endpoint body classifiers | `src/kiro/endpoint/mod.rs` |
| Self-heal / selection | tests inside `token_manager.rs` |
| Cache metering | `src/anthropic/cache_metering.rs` |
| Config defaults | `src/model/config.rs` |

Run: `cargo test`

When fixing a bug: add a regression test next to the logic when feasible (especially classifiers and mappers).

There is no heavy integration test harness required for every change; do not invent Docker-based CI steps for local agent verification if environment forbids Docker.

---

## Forbidden / high-risk patterns

| Avoid | Why |
|-------|-----|
| Logging secrets | Account takeover / key leak |
| Disabling constant-time key compare | Timing side channels |
| Infinite retry on 429 | Amplifies rate limits (budget is intentional) |
| Auto-enabling Suspended credentials | 0.7.4 governance |
| Hardcoding only static model allowlists for routing | 0.7.3 dynamic discovery + passthrough |
| Editing `admin-ui` without rebuild when shipping binary | Embed serves `admin-ui/dist` |
| Committing `config.json` / `credentials.json` / `client_api_keys.json` | gitignored for a reason |
| Using `adminApiKey` empty string as “enabled” | main treats empty as disabled |

---

## Large-file edits

`token_manager.rs`, `stream.rs`, `converter.rs`, `admin/service.rs` are multi-thousand-line modules. Preferred approach:

- Minimal surgical change
- Colocated tests
- No drive-by renames across the whole file

---

## PR / change checklist (backend)

- [ ] Correct layer (anthropic vs kiro vs admin)
- [ ] Errors mapped to proper HTTP status
- [ ] No secret leakage in logs or API messages
- [ ] Config/credentials backward compatible
- [ ] `cargo test` for touched logic
- [ ] Trace/usage updated if request outcomes change
