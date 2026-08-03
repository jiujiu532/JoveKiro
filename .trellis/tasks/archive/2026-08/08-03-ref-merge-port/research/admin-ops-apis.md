# Admin 运维 API 合并研究

## 1. 路由对照

| API | 参考 | 当前 | 说明 |
|-----|------|------|------|
| `POST /credentials/{id}/test` | ✅ | ❌ | pin 测单号响应 |
| `GET /credentials/{id}/models` | ✅ | ✅ | 两边都有 |
| `GET /models` + `POST /models/test` | ❌ | ✅ | 当前全局模型发现/测 |
| `GET/PUT /config/retry-policy` | ✅ | ❌ | 见 retry-policy-merge |
| `GET/PUT /config/proxy-balancing` | ✅ | ❌ | 代理均衡 |
| `GET/PUT /config/self-heal` | ❌ | ✅ | 当前独有 |
| `POST /proxy-pool/check-url` | ✅ | ❌ | 任意 URL 探活 |
| `POST /proxy-pool/check-all` | ✅ | ✅ | 两边有 |
| `DELETE /traces` | ✅（get+delete） | ❌（仅 get） | 清空 traces |
| ` /model-mappings*` | ✅ | ❌ | 见 model-mappings 文 |
| load_balancing `least_conn` | ✅ token_manager | ❌ 仅 priority/balanced | 调度模式 |

## 2. pin test 细节

- Handler：`test_credential_response`（admin/handlers.rs:161）  
- Service：`service.test_credential_response` → provider `test_credential_response`  
- token：`acquire_context_for_id(id)` — **不走负载均衡**（参考 token_manager）  
- 用途：运维验证单号可用性，与 `/models/test`（模型向）互补  

**当前缺口**：有 per-id models/balance/refresh，无「发一条真实上游请求看响应」的 pin test。

## 3. UI（参考 admin-ui）

- retry-policy / proxy-balancing：配置类面板或 credentials API 模块  
- credential test：credentials 列表操作  
- model-mappings：独立 dialog + topbar  
- check-url：proxy 池工具  

当前 UI 无上述入口（self-heal / models 为当前独有）。

## 4. 冲突与共存

| 当前能力 | 冲突？ |
|----------|--------|
| self-heal config | 无；并列 `/config/*` |
| `/models` `/models/test` | 无；test 是模型维，pin 是账号维 |
| KAM import | 无 |
| suspended detection | pin test 应能表面返回 suspended/403，不绕过禁用逻辑 |

## 5. 优先级与工作量

| 项 | 优先级 | 工作量 | Stage |
|----|--------|--------|-------|
| pin credential test | P1 | S–M | **A** |
| DELETE traces | P3 | S | A 可选 |
| check-url | P3 | S | A 可选 |
| retry-policy API | P1 | M | C |
| proxy-balancing | P2–P3 | S–M | D |
| least_conn | P2 | M | D |

## 6. 建议 Stage A 包

1. **必选**：`POST /credentials/{id}/test` + `acquire_context_for_id`（若缺失则加）  
2. **可选**：`DELETE /traces`（确认仅 adminApiKey、有审计日志）  
3. **可选**：`check-url`  
4. **不做**：retry-policy（归 C）、mappings（归 D）

## 7. 安全

- 全部走现有 admin 鉴权（`x-api-key` / adminApiKey）  
- test 响应：**禁止**回传 refresh_token / access_token / 完整 cookie  
- 可返回：status、截断 body、latency、endpoint 名、错误分类  
- clear traces：破坏性，建议二次确认 UI；API 可保留  

## 8. Spec

- `.trellis/spec/backend/persistence-guidelines.md`  
- `.trellis/spec/frontend/index.md`  
- `.trellis/spec/backend/quality-guidelines.md`  
