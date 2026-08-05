# JoveKiro

[English](./README.en.md) | 简体中文

**基于 [hank9999/kiro.rs](https://github.com/hank9999/kiro.rs) 的二次开发**（二进制包名仍为 `kiro-rs`）。

JoveKiro 是用 Rust 编写的 **Anthropic Messages / OpenAI Chat Completions & Responses** 兼容代理：把客户端请求转发到 **Kiro / Amazon Q** 账号池，并内嵌 Admin UI 管理凭据、客户端 Key、分组、代理池、用量与请求追踪。

与 AWS、Kiro、Amazon Q、Anthropic 等官方实体无关；仅供研究与自用。

仓库：<https://github.com/jiujiu532/JoveKiro>  
当前版本：**v0.5.1**（本 fork 版本线从 0.5.0 起算）

---

## 功能概览

- **协议兼容**：`/v1/messages`、`/v1/models`、`/v1/chat/completions`、`/v1/responses`、Claude Code `/cc/v1/*`
- **多凭据池**：OAuth / Social / IdC / API Key 等；自动刷新、优先级或均衡调度、故障转移与自愈
- **分组隔离**：客户端 Key 的 `group` 只调度匹配的上游账号
- **账号治理**：生命周期（active / quarantine / trash）、回收站、hygiene 扫描、导入批次处置
- **模型映射**：请求时把源模型名（如 `gpt-5.5`）改写为目标模型；源名不进 `/v1/models`；默认空表
- **测试响应**：Admin 对单账号 pin 测真实 hello 请求
- **可观测**：用量 JSONL、SQLite `traces.db`、Admin 概览与失败统计
- **在线更新**：从本仓库 GitHub Releases / GHCR 拉取二进制或镜像

---

## 快速开始

### Docker（推荐）

```bash
curl -O https://raw.githubusercontent.com/jiujiu532/JoveKiro/main/docker-compose.yml
docker compose up -d
```

默认镜像：`ghcr.io/jiujiu532/jovekiro:latest`，端口 **8990**，配置目录挂载 `./data/`。

指定版本：

```bash
KIRO_RS_IMAGE=ghcr.io/jiujiu532/jovekiro:0.5.1 docker compose up -d
```

### 本地二进制

1. 从 [Releases](https://github.com/jiujiu532/JoveKiro/releases/latest) 下载对应平台产物  
2. 或自行构建：

```bash
cd admin-ui && bun install && bun run build && cd ..
cargo build --release --locked
./target/release/kiro-rs
```

首次运行会在工作目录生成 `config.json`、`credentials.json` 等。

---

## 调用示例

默认监听 `http://127.0.0.1:8990`（以你的 `config.json` 为准）。请求头使用 **客户端 Key**（`config.apiKey` 或 Admin 生成的 `sk-…`），不是 Admin 登录密钥。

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

OpenAI 形态：

```bash
curl http://127.0.0.1:8990/v1/chat/completions \
  -H "content-type: application/json" \
  -H "authorization: Bearer YOUR_CLIENT_KEY" \
  -d '{
    "model": "claude-sonnet-4-6",
    "messages": [{"role": "user", "content": "hi"}]
  }'
```

### 主要路由

| 路径 | 说明 |
|------|------|
| `POST /v1/messages` | Anthropic Messages |
| `GET /v1/models` | 模型列表 |
| `POST /v1/chat/completions` | OpenAI Chat Completions |
| `POST /v1/responses` | OpenAI Responses |
| `POST /cc/v1/messages` | Claude Code 兼容 |
| `/admin` | Admin UI |
| `/api/admin/*` | Admin API（`x-api-key: adminApiKey`） |

---

## 配置与凭据

- **`config.json`**：`host`/`port`、`apiKey`（入站客户端系统 Key）、`adminApiKey`（Admin；空则关闭 Admin）、负载均衡、自愈、日志保留等  
- **`credentials.json`**：上游 Kiro 账号（OAuth / refreshToken / API Key 等）  
- **`client_api_keys.json`**：Admin 生成的客户端 Key  
- **`groups.json` / `model_mappings.json` / `proxy_pool.json` / `traces.db` / `usage_log.*.jsonl`**：同目录持久化

密钥说明：

| 类型 | 用途 | 位置 |
|------|------|------|
| 客户端 Key | 调用 `/v1/*` | `apiKey` 或 Admin 生成 |
| Admin Key | 登录 `/admin` 与 Admin API | `adminApiKey` |
| 上游凭据 | 访问 Kiro / Q | `credentials.json` |

运行时文件默认 gitignore，请勿提交。

---

## Admin UI

浏览器打开 `http://<host>:<port>/admin`，使用 `adminApiKey` 登录。

- 概览 / 凭据 / 客户端 Key / 分组 / 请求日志 / **账号治理**  
- 顶栏：负载均衡、可用模型、**模型映射**、在线更新  
- 凭据：验活、**测试响应**、代理、优先级、禁用与重登  
- 治理：回收站 restore/purge、hygiene 配置与执行、导入批次批量处置

在线更新与「检查新版本」读取 **`jiujiu532/JoveKiro`** 的 GitHub Releases（可选配置 GitHub Token 提高 API 限额）。

---

## 发布产物

[GitHub Releases](https://github.com/jiujiu532/JoveKiro/releases) 提供多平台二进制；镜像：

- `ghcr.io/jiujiu532/jovekiro:<version>`
- `ghcr.io/jiujiu532/jovekiro:latest`

---

## 开发

```bash
# 前端
cd admin-ui && bun install && bun run dev

# 后端（需已 build 过 admin-ui 才能嵌入完整 UI）
cargo test
cargo build --release --locked
```

发布检查：`cargo test && (cd admin-ui && bun run build) && git diff --check`

---

## License

以仓库根目录 License 文件为准。二次开发请遵守上游与本仓库许可；使用风险由使用者自行承担。

## 致谢

- [hank9999/kiro.rs](https://github.com/hank9999/kiro.rs) 及社区贡献者  
- 相关协议与上游能力参考社区实现（Kiro / Amazon Q 生态）
