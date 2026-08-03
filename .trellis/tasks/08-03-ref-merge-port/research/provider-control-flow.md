# Provider / token_manager 控制流合并研究

## 1. 当前调用链

```
handlers (anthropic/openai/responses)
  → KiroProvider::call_api / call_api_stream / call_mcp
    → call_api_with_retry
         acquire_context(model, group)     # token_manager
         ensure_profile_arn
         endpoint_for → build request → execute
         分类错误 → report_*_for_request / sleep / continue
    → 返回 KiroCallResult { response, credential_id }
  → stream/converter 映射客户端 SSE
```

**acquire 预算（当前）**：  
`max_attempts = (total_count_in_group * MAX_FAILURES_PER_CREDENTIAL).max(1)`  
— 按 **total**（含 disabled）膨胀，无 `MAX_ACQUIRE_ATTEMPTS` 封顶。  
无号时 `try_self_heal`（受冷却与连续轮数配置）。

**load balancing**：`priority` | `balanced`（无 least_conn）。

## 2. 参考调用链增量

- `endpoints: HashMap<String, Arc<dyn KiroEndpoint>>` + `default_endpoint`  
- `execute_api_request` / `execute_api_request_with_proxy_failover`  
- `effective_retry_policy` → 动态 max_retries  
- 错误路径插入 **fallback_chain**（同号换桶）  
- 429：Failover vs 其它 mode（cooldown / switch）  
- acquire：`available_count_in_group * failures`，**`.min(MAX_ACQUIRE_ATTEMPTS=6)`**  
- `acquire_context_for_id`（Admin pin）  
- `least_conn` + in_flight 计数  
- `rate_limited_until` 等额外冷却字段  

参考 **无** 当前级别的 self-heal 配置化 / suspended 检测 / model_cache 深度集成。

## 3. 统一目标顺序（编号）

对 **单次 attempt**：

1. **validation 前置**（map_model / 工具；在 handler 层）  
2. **acquire_context**（available 基数 + cap；可选 exclude set）  
3. **ensure_profile_arn**  
4. **execute primary endpoint**  
5. **成功** → report_success_for_request  
6. **402 配额 / 400 / client_validation** → 既定  
7. **401/403** → suspended → force_refresh → report_failure  
8. **524 / gateway_timeout** → 立即失败（**不** fallback）  
9. **408|429|5xx → fallback_chain**（同号、不计 attempt）  
10. 链失败后 **account_throttled？** → report_account_throttled / 换号  
11. **普通瞬态** → 退避；若 policy 允许则换号  
12. 其它 4xx / 未知 → 既定  
13. 循环耗尽 → 返回 last_error（保留类型化 429）

## 4. 禁止覆盖

| 保留 | 原因 |
|------|------|
| self-heal 配置与 try_self_heal 冷却/轮数 | 0.7.4 运维核心 |
| suspended 检测 | 防复活封号 |
| model_cache + 动态 /models | 产品差异化 |
| custom_models + passthrough map_model | 模型兼容 |
| report_*_for_request 系列 | 与 group/model 过滤绑定 |
| OpenAI 嵌 anthropic 布局 | 与参考 src/openai 不同 |
| KAM import / GHCR | 工程资产 |

## 5. acquire available+cap 提案

移植参考公式：

```text
available = available_count_in_group(group)
max_attempts = (available * MAX_FAILURES_PER_CREDENTIAL).min(MAX_ACQUIRE_ATTEMPTS).max(1)
```

- `MAX_ACQUIRE_ATTEMPTS = 6`（可配置但有默认）  
- 降低「大量 disabled 时 acquire 空转」导致的首字延迟  
- **与 self-heal 兼容**：heal 成功后 available 上升，下一轮预算恢复  

建议作为 **B 阶段配套小改** 或 A 后独立 commit，单测覆盖禁用膨胀场景。

## 6. 小项笔记

| 项 | 建议 |
|----|------|
| profileArn GC | 可选；低优；避免重复 ListAvailableProfiles 已有 attempted set |
| emit_stage | 可随 fallback 增强 trace outcome；非阻塞 |
| force_web_search_loop | **只合条件语义**，不替换当前 websearch_loop / responses 主体 |

## 7. 风险文件（implement.md）

- `src/kiro/provider.rs`  
- `src/kiro/token_manager.rs`  
- `src/kiro/endpoint/*`  
- `src/model/config.rs`  
- `src/admin/{handlers,router,service,types}.rs`  
- `src/anthropic/{converter,openai,responses}.rs`（仅 mappings 波次）  

## 8. 集成场景

1. 单号 ide 429 → runtime 200  
2. 双桶皆 429 + account throttle 文案 → 冷却换号  
3. 524 → 单次失败无链  
4. suspended 403 → 禁用且不 self-heal  
5. 全 disabled → self-heal 一轮后恢复  
6. 默认 retry 次数与改前 baseline 一致  
7. pin test 指定 id 不改变 current_id 调度（若 update_current 语义）  

## 9. Spec

- credential-scheduling / error-handling / anthropic-layer / directory-structure  
