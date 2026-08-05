# 治理安全与黑盒验收研究

## 分类矩阵

| 输入 | reasonCode | 默认 disposition | 自动动作 |
|---|---|---|---|
| HTTP 2xx hello | healthy | keep | 记录成功 |
| 403 + TEMPORARILY_SUSPENDED/locked/unusual activity | suspended | deleteCandidate | P0 可确认硬删；P1 进回收站 |
| invalid_grant/invalid refresh | invalidRefreshToken | deleteCandidate 或待重登 | 默认不硬删，按配置隔离 |
| 402/quota exhausted | quotaExceeded | disableCandidate | 禁用，不删 |
| 429 | rateLimited | cooldown | 冷却，不删 |
| timeout/代理/网络 | timeout/networkError | environmentError | 不处置 |
| 5xx/解析未知 | upstream5xx/unknown | environmentError/unknown | 不处置 |

## 必须安全阀

- hygiene enabled 可关闭；dry-run 默认 true。
- 单轮最大动作数；可用数低于 min_available 立即停止。
- Manual 账号不自动删除；Suspended 不自愈。
- 审计只记录 id/脱敏标识/reason/rule/time/result，不记录 token/secret。
- 自动进入 trash 保留 7 天，支持 restore；purge 是明确到期或人工动作。

## 黑盒验收

- P0：50 条结果中 Suspended 行默认候选；timeout/429 不候选；确认删除后列表和结果一致；部分失败显示失败项。
- P1：dry-run 不改凭据；关闭开关不执行；Suspended 可入 trash、不可调度、7 天内可恢复；Manual 不自动清理；低于最低可用数停止。
- P2：导入 summary 返回 batchId；重启后 batchId 可查询；按批筛选/整批处置；重复、失败、回滚计数准确。
