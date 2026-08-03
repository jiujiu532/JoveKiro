# Design: 参考仓可合并能力适配移植

> 状态：research-converged（2026-08-03）  
> 依据：`research/*.md` + PRD

## 1. Architecture & Boundaries

```
Client → anthropic handlers → KiroProvider
                              ├─ MultiTokenManager.acquire_context  (+ available×cap)
                              ├─ Endpoint registry + fallback_chain  [B]
                              ├─ RetryPolicy (default=Failover≡现状) [C]
                              └─ self-heal / suspended / report_*   [保留]
Admin → pin test [A] · retry-policy [C] · mappings [D]
```

| 模块 | 策略 |
|------|------|
| `kiro/endpoint/*` | 新增 runtime 等；trait 加 `fallback_chain` |
| `KiroProvider` | 抽 `execute_api_request`；插入 fallback；禁整文件覆盖 |
| `token_manager` | available 预算 + cap；`acquire_context_for_id`；禁整盖 |
| `model/config` | 新字段全部 `serde(default)` |
| `custom_models` / OpenAI responses / KAM / self-heal | **保留** |

## 2. Control Flow（不变量）

单次 attempt 内顺序（详见 `research/provider-control-flow.md`）：

1. acquire（available 基数 + `MAX_ACQUIRE_ATTEMPTS`）  
2. ensure_profile_arn  
3. execute primary  
4. 402 / 400 / client_validation / 401·403·suspended — 既定快路径  
5. **524 — 立即失败，不进链**  
6. **408|429|5xx → fallback_chain（同号、不计 attempt、不退避）**  
7. 链失败 → account_throttle（若命中）  
8. 普通瞬态退避；仅非默认 RetryMode 才可扩大换号  
9. report / traces  

不变量：
- fallback 成功 ⇒ 不对该错误 cooldown 当前号  
- 默认 RetryMode 下 `max_retries` 与 0.7.4 公式一致：`(n*3).min(4)`  
- 普通 429 默认**不**换号（与参考 Failover 预设的 switch 标志区分）

## 3. Config 草案

| 字段 | 默认 | 阶段 |
|------|------|------|
| （行为）endpoint fallback | 有 runtime 后对 ide 生效 | B |
| `retryMode` | `failover` | C |
| `retryPolicy` | null | C |
| `loadBalancingMode` 扩 `least_conn` | 不改默认 `priority`/`balanced` | D |
| 既有 selfHeal* / customModels / modelCacheTtl | 不变 | — |

## 4. 端点分期

| 步 | 注册 | 链 |
|----|------|-----|
| B1 | `runtime` | ide ↔ runtime |
| B2 | codewhisperer, amazonq | 扩 IDE 链 |
| B3 | runtime_cli | cli ↔ runtime_cli |

协议隔离：IDE 链与 CLI 链永不相交。

## 5. Admin 增量

| API | 阶段 |
|-----|------|
| `POST /credentials/{id}/test` | A |
| `DELETE /traces` / `check-url` | A 可选 |
| `GET/PUT /config/retry-policy` | C |
| model-mappings CRUD | D |

安全：admin 鉴权；test 响应脱敏。

## 6. Compatibility & Rollback

- 旧 config 无新字段 ⇒ 行为 = 0.7.4  
- 回滚：关 fallback 注册 / RetryMode=failover / 二进制回退  
- 不改 credentials.json schema（endpoint 名字段已存在则可填 `runtime`）

## 7. Rollout

| 阶段 | 内容 |
|------|------|
| **A** | pin test（+ 可选 traces/check-url） |
| **B** | execute 抽取 + runtime + fallback + acquire cap |
| **C** | RetryPolicy 可配（默认零回归） |
| **D** | mappings / least_conn / proxy balancing / 小补丁 |

首波已确认：**A+B+C**（2026-08-03）。

## 8. Trade-offs

| 选择 | 收益 | 代价 |
|------|------|------|
| 适配移植 | 保留 0.7.4 优势 | 手工合并 |
| 先 ide↔runtime | 独立桶、风险可控 | 短期非满链 |
| Failover≠参考 switch 默认 | 不改变现网 429 语义 | 与参考预设字面不完全一致 |
| mappings 延后 | 避免双表/gpt 冲突 | Codex 热改暂缺 |

## 9. Open Design Points

- [x] 6 端点与链映射 — 见 endpoint research  
- [x] 可降级集合 — 408|429|5xx；524 除外  
- [x] Retry 默认对齐策略 — Failover≡现状公式  
- [x] pin test 用 for_id — 是  
- [ ] least_conn 插入点细节 — D 阶段再开  

## 10. Spec 更新点（实现后）

credential-scheduling · error-handling · anthropic-layer · directory-structure · frontend  
