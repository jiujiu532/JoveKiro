# JoveKiro

[简体中文](./README.md) | English

**Secondary development based on [hank9999/kiro.rs](https://github.com/hank9999/kiro.rs)** (crate/binary name remains `kiro-rs`).

JoveKiro is a Rust proxy that speaks **Anthropic Messages** and **OpenAI Chat Completions / Responses**, forwards traffic to a pool of **Kiro / Amazon Q** accounts, and ships an embedded Admin UI for credentials, client keys, groups, proxies, usage, and request traces.

Not affiliated with AWS, Kiro, Amazon Q, or Anthropic. Research and self-hosting only.

Repo: <https://github.com/jiujiu532/JoveKiro>  
Current version: **v0.5.1** (this fork’s version line starts at 0.5.0)

---

## Features

- **Protocol compatibility**: `/v1/messages`, `/v1/models`, `/v1/chat/completions`, `/v1/responses`, Claude Code `/cc/v1/*`
- **Credential pool**: OAuth / Social / IdC / API keys; refresh, priority or balanced scheduling, failover and self-heal
- **Group isolation**: a client key’s `group` only schedules matching upstream accounts
- **Account governance**: lifecycle (`active` / `quarantine` / `trash`), recycle bin, hygiene scans, import-batch disposal
- **Model mapping**: rewrite request model names at runtime (e.g. `gpt-5.5` → Claude); sources are not listed in `/v1/models`; empty by default
- **Response test**: Admin pin-test that sends a real hello request on one account
- **Observability**: usage JSONL, SQLite `traces.db`, overview and failure stats
- **In-app updates**: pull binaries/images from this repo’s GitHub Releases / GHCR

---

## Quick start

### Docker (recommended)

```bash
curl -O https://raw.githubusercontent.com/jiujiu532/JoveKiro/main/docker-compose.yml
docker compose up -d
```

Default image: `ghcr.io/jiujiu532/jovekiro:latest`, port **8990**, config volume `./data/`.

Pin a version:

```bash
KIRO_RS_IMAGE=ghcr.io/jiujiu532/jovekiro:0.5.1 docker compose up -d
```

### Local binary

1. Download a build from [Releases](https://github.com/jiujiu532/JoveKiro/releases/latest), or  
2. Build yourself:

```bash
cd admin-ui && bun install && bun run build && cd ..
cargo build --release --locked
./target/release/kiro-rs
```

First run creates `config.json`, `credentials.json`, etc. next to the process working directory.

---

## API usage

Default listen address is often `http://127.0.0.1:8990` (see your `config.json`). Use a **client key** (`config.apiKey` or an Admin-generated `sk-…`), not the Admin login key.

```bash
curl http://127.0.0.1:8990/v1/messages \
  -H "content-type: application/json" \
  -H "x-api-key: YOUR_CLIENT_KEY" \
  -H "anthropic-version: 2023-06-01" \
  -d '{
    "model": "claude-sonnet-4-6",
    "max_tokens": 256,
    "messages": [{"role": "user", "content": "hi"}]
  }'
```

OpenAI-style:

```bash
curl http://127.0.0.1:8990/v1/chat/completions \
  -H "content-type: application/json" \
  -H "authorization: Bearer YOUR_CLIENT_KEY" \
  -d '{
    "model": "claude-sonnet-4-6",
    "messages": [{"role": "user", "content": "hi"}]
  }'
```

### Main routes

| Path | Description |
|------|-------------|
| `POST /v1/messages` | Anthropic Messages |
| `GET /v1/models` | Model list |
| `POST /v1/chat/completions` | OpenAI Chat Completions |
| `POST /v1/responses` | OpenAI Responses |
| `POST /cc/v1/messages` | Claude Code compatible |
| `/admin` | Admin UI |
| `/api/admin/*` | Admin API (`x-api-key: adminApiKey`) |

---

## Config & credentials

- **`config.json`**: host/port, `apiKey` (inbound system client key), `adminApiKey` (empty disables Admin), LB, self-heal, log retention, etc.
- **`credentials.json`**: upstream Kiro accounts
- **`client_api_keys.json`**: Admin-managed client keys
- **`groups.json` / `model_mappings.json` / `proxy_pool.json` / `traces.db` / `usage_log.*.jsonl`**: same data directory

| Kind | Role | Storage |
|------|------|---------|
| Client key | Call `/v1/*` | `apiKey` or Admin-generated |
| Admin key | `/admin` + Admin API | `adminApiKey` |
| Upstream credentials | Kiro / Q | `credentials.json` |

Runtime secrets are gitignored — never commit them.

---

## Admin UI

Open `http://<host>:<port>/admin` with `adminApiKey`.

- Overview / credentials / client keys / groups / traces / **account governance**  
- Top bar: load balancing, available models, **model mappings**, online update  
- Credentials: verify, **response test**, proxy, priority, disable, re-login  
- Governance: recycle-bin restore/purge, hygiene config/run, import-batch bulk dispose  

Update checks use **`jiujiu532/JoveKiro`** GitHub Releases (optional GitHub token for higher API limits).

---

## Artifacts

[GitHub Releases](https://github.com/jiujiu532/JoveKiro/releases) ship multi-platform binaries. Images:

- `ghcr.io/jiujiu532/jovekiro:<version>`
- `ghcr.io/jiujiu532/jovekiro:latest`

---

## Development

```bash
cd admin-ui && bun install && bun run dev
cargo test
cargo build --release --locked
```

Pre-release: `cargo test && (cd admin-ui && bun run build) && git diff --check`

---

## License

See the repository license file. Use at your own risk.

## Acknowledgements

- [hank9999/kiro.rs](https://github.com/hank9999/kiro.rs) and community contributors  
- Related community work around the Kiro / Amazon Q ecosystem
