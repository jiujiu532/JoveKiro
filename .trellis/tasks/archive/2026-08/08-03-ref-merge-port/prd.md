# 参考仓可合并能力适配移植

## Goal

将 `参考/kiro.rs-admin-master`（kiro-rs 0.6.11 系、liuran001/kiro.rs-admin 血脉）中**已验证可合并、且当前仓缺失**的能力，以**适配移植**方式并入 JoveKiro（0.7.4），在不削弱现有 self-heal / suspended / model_cache / custom_models / OpenAI Responses / KAM 等优势的前提下，提升上游容错（多端点降级）、可运维性（重试策略、凭证探测）与可选兼容层（热映射等）。

用户价值：
- 同一账号在 429/5xx 时可先换桶/端点，减少整号被 throttle 的浪费
- 运维可配置重试策略，且默认行为与当前保守策略一致
- 管理端可 pin 测单凭证、可选模型热映射，降低运维摩擦

## Background / Confirmed Facts

| 项 | 事实 |
|----|------|
| 当前仓 | `D:\Python\JoveKiro`，版本约 0.7.4，远程 `jiujiu532/JoveKiro`，分支 `main` |
| 参考仓 | `D:\Python\JoveKiro\参考\kiro.rs-admin-master`，约 0.6.11 全栈（非纯 Admin SPA） |
| 合并原则 | **适配移植 only**；禁止整文件覆盖 `provider` / `token_manager` / OpenAI 嵌 anthropic 模块 |
| 当前独有须保留 | self-heal、suspended 检测、model cache、`custom_models`+passthrough、`map_model` 动态、KAM import、`/config/self-heal`、`/models`+`/models/test`、GHCR CI |
| 参考独有高价值 | 6 端点 + `fallback_chain`；`RetryMode`/`RetryPolicy`；pin `/credentials/{id}/test`；`model_mappings`；`least_conn`；代理均衡；`DELETE /traces`；`check-url` |
| 会话前研究 | 已完成四路只读合并评估（端点 / provider·协议 / admin 策略 / model_mappings），结论见下方 Scope |

## In Scope（本任务文档阶段 + 后续实现分期）

本轮用户指令：**开 Trellis 任务 + 多 agents 并行深度研究 + 先写文档**。  
实现代码**不在本轮**；待规划终审批准后 `task.py start` 再进 Phase 2。

### 产品能力范围（实现期目标，按优先级）

| ID | 能力 | 优先级 | 说明 |
|----|------|--------|------|
| R1 | 多端点 + `fallback_chain` | P0 | 先 IDE/runtime 链；降级在账号 throttle / 普通换号之前；链内不耗 attempt、不换号 |
| R2 | `RetryMode` / `RetryPolicy` | P1 | 默认=当前保守；硬顶；不放开无界 429 |
| R3 | pin 凭证测试 API（+ 可选 UI） | P1 | 补 AvailableModels / 健康探测 |
| R4 | acquire 预算：available + cap | P1 | 与 retry 预算对齐 |
| R5 | 可选 429 换号开关 | P2 | 默认关或保持当前语义 |
| R6 | `model_mappings` 热映射 | P2 | 空默认表；不搬 gpt 全量折叠；不替代 custom_models |
| R7 | 小运维：least_conn / 代理均衡 / DELETE traces / check-url / profileArn GC / emit_stage | P2–P3 | 第二波 |
| R8 | force_web_search_loop **条件语义** | P2 | 只合条件，不换当前 websearch 主体 |

### 文档交付（本轮必达）

- [ ] `prd.md` 收敛（本文件）
- [ ] `research/*` 多主题深研落盘
- [ ] `design.md` 架构边界 / 数据流 / 兼容 / 回滚
- [ ] `implement.md` 分阶段 checklist / 验证命令 / 风险文件
- [ ] `implement.jsonl` / `check.jsonl` 真实条目（非 seed）

## Out of Scope

- 整文件覆盖 `src/kiro/provider.rs`、`src/kiro/token_manager.rs`
- 移除或削弱 self-heal / suspended / model_cache / custom_models / KAM / OpenAI Responses
- 参考默认 `gpt-5.x → opus` 种子 + `openai_model_to_kiro_model` 全量 gpt 折叠
- 把 mapping 源名并入 `/v1/models`
- 无界 429 重试；放宽 `MAX_TOTAL_RETRIES` 硬顶到危险区间
- 改写 GHCR/CI 为 Docker Hub；硬编码 ZyphrZero 更新源
- 本轮直接改业务代码、发版、push（未经用户后续批准）

## Requirements

### 功能需求

1. **R1 多端点降级**：同一 credential 在 408/429/5xx（及设计认可的可降级错误）上可按配置链切换 endpoint/bucket，再失败才进入账号级 throttle / 换号 / self-heal 路径。
2. **R2 重试策略可配**：支持至少「当前等价默认」与「可配置退避/次数（硬顶内）」；Admin 可读写；默认不改变现网行为。
3. **R3 凭证 pin 测**：可对指定 credential id 发起探测请求并返回可观测结果（成功/失败原因/可选模型列表摘要）。
4. **R4 预算一致**：acquire / retry 使用 available 与 cap，避免与 self-heal 复活逻辑打架。
5. **R6（可选分期）model_mappings**：运行时 CRUD；源名不进 `/v1/models`；优先级 `mappings > custom_models > normalize > passthrough`；默认表空。
6. **兼容**：旧 `config.json` / `credentials.json` 无新字段时行为与 0.7.4 一致（serde default）。

### 非功能 / 约束

- 适配移植；复用现有 manager / AdminState 注入模式
- 核心路径保持简体中文注释风格（与仓库一致处）
- 相关单测必须通过；新增逻辑优先 colocated `#[cfg(test)]`
- 不引入本地 Docker 依赖做验证

## Acceptance Criteria

### 文档阶段（当前）

- [ ] 四类以上 research 文件落在 `research/`，覆盖：端点降级、retry 策略、admin 运维 API、model_mappings vs custom_models、provider 控制流顺序
- [ ] `design.md` 给出模块边界、控制流顺序、配置字段草案、与 self-heal 的交互、分阶段 rollout
- [ ] `implement.md` 给出阶段 A/B/C 清单、风险文件、验证命令、回滚点
- [ ] jsonl manifests 含真实 spec/research 路径
- [ ] 规划终审摘要已呈现，且**阻塞性问题清单为空或已 defer 并写明**

### 实现阶段（批准后，分期验收）

- [ ] AC-R1：模拟 429 时同 credential 先走 fallback 链，日志/trace 可观测；链失败后才换号/throttle
- [ ] AC-R2：默认配置下重试次数/行为与移植前基线一致；调高策略时仍受硬顶约束
- [ ] AC-R3：`POST/GET`（以设计为准）pin test 返回结构化结果；无效 id 明确错误
- [ ] AC-R4：available=0 时不错误超发；与 self-heal 单测不回归
- [ ] AC-compat：无新字段配置冷启动成功；`cargo test` 通过
- [ ] AC-forbid：diff 中无整文件删除当前 self-heal/suspended/custom_models 主路径

## Open Questions（产品决策）

| ID | 问题 | 决定 | 状态 |
|----|------|------|------|
| Q1 | 首实现波次 | **A+B+C**（pin test + ide↔runtime fallback + RetryPolicy） | **已确认 2026-08-03** |
| Q2 | model_mappings 是否进首波？ | **否（Phase D）** | 已确认（随首波边界） |
| Q3 | 多端点首开范围？ | **仅 ide↔runtime（B1）** | 已确认 |
| Q4 | 是否拆 parent/child？ | **否，单任务 phase commits** | 已确认 |

阻塞性问题：**无**。

## Risks

- provider 控制流顺序错误 → 与 self-heal/throttle 双扣或永不降级
- RetryPolicy 默认值偏激进 → 加速封号
- model_mappings 默认种子误伤 gpt-5.6 透传
- 参考 OpenAI 独立 crate 布局与当前 `anthropic/openai.rs` 不一致 → 整搬失败

## Notes

- 研究输出必须落盘 `research/`，不得只在对话里。
- 用户已授权：**开 task + 多 agents 深研 + 先写文档**；**未**授权 `task.py start` 与改产品代码。
