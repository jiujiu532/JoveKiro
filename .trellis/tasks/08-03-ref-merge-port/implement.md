# Implement: 参考仓可合并能力适配移植

> 状态：research-converged · **未** `task.py start`

## 0. Preflight

- [x] Task `.trellis/tasks/08-03-ref-merge-port`
- [x] PRD / design / implement
- [x] research 五文件
- [x] implement.jsonl / check.jsonl
- [x] 用户确认 Q1 波次 = **A+B+C**
- [x] 规划按 A+B+C 收敛
- [x] `task.py start` → in_progress；三路 trellis-implement 并行 A/B/C

## 1. Research（完成）

见 `research/README.md`。

## 2. Phase A — 运维（低风险）✅

1. [x] `acquire_context_for_id`  
2. [x] `POST /api/admin/credentials/{id}/test` + service/provider 探测  
3. [x] 响应脱敏 helper + 相关单测  
4. [x] 可选：`DELETE /traces`（check-url 未做）  
5. [ ] 验证：本机无 cargo，待有工具链时 `cargo test`  

回滚：删路由。

## 3. Phase B — fallback（P0）✅ 接线完成

1. [x] trait `fallback_chain` 默认 `[]`  
2. [x] 抽 `execute_api_request`  
3. [x] `runtime` endpoint + 注册表  
4. [x] `ide` 链 → `[runtime]`；`runtime` 链 → `[ide]`  
5. [x] 524 之后、account_throttle 之前插入 fallback 环  
6. [x] acquire：`available * 3` min 6  
7. [x] 端点链单测（CLI 空链 / ide↔runtime）；端到端 429→备用 待 cargo  

风险文件：`provider.rs`、`token_manager.rs`、`endpoint/*`、`config.rs`  
回滚：不注册 runtime / 空链。

## 4. Phase C — RetryPolicy ✅

1. [x] Config 类型 + 默认 failover  
2. [x] Failover 路径绑定现状 `(n*3).min(4)` 与现 delay  
3. [x] 非默认 mode + `MAX_POLICY_TOTAL_RETRIES`  
4. [x] Admin GET/PUT  
5. [x] 单测：default/baseline/硬顶（静态存在；待 cargo 跑） 

## 5. Phase D — 第二波

- model_mappings（空默认、不折叠 gpt）  
- least_conn、proxy balancing  
- B2/B3 端点扩链  
- force_web_search 条件语义  

## 6. Validation

```bash
cargo test
cargo test fallback
cargo test retry
cd admin-ui && bun run build && cd ..
git diff --check
```

无本地 Docker。

## 6.1 审查修复（A+B+C 后多 agent 并行）

| 级别 | 项 | 处理 |
|------|----|------|
| HIGH | acquire 入口 available=0 时 max_attempts=1，自愈后不重算 | `acquire_max_attempts` + heal 成功后重算；单测 |
| MED | pin 测缺 `with_origin` / 无超时 | provider + service 90s timeout |
| MED | MCP 无条件 `report_rate_limited`（含 cooldown=0） | 仅 `cooldown > 0` |
| MED | `set_retry_policy` 落盘 IO 映射 400 | 校验 400 / persist 500 |
| MED | MCP 无 fallback_chain / 524 / account_throttle | **有意 scope 收窄**；provider 注释说明 |
| LOW | Failover 注释写「可用」实为 total | 已改注释 |
| defer | `report_rate_limited` 仍 `total_failure_count+=1`；clear_traces 静默 0 | 第二波再看 |

## 7. Parent/Child

默认单任务 phase commits。若并行多人再拆：
- `ref-merge-a-ops` / `ref-merge-b-fallback` / `ref-merge-c-retry`

## 8. DoD

文档期：research+design+implement+jsonl+终审摘要。  
实现期：对应 AC + test 绿 + 本地 commit（不 push 除非允许）。  
