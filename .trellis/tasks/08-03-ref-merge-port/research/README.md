# Research index

主会话在 subagent 连接中断后完成只读深研并落盘（2026-08-03）。

| 文件 | 主题 | 结论摘要 |
|------|------|----------|
| [endpoint-fallback-chain.md](./endpoint-fallback-chain.md) | 多端点降级 | P0；先 ide↔runtime；链在 throttle 前；同协议 |
| [retry-policy-merge.md](./retry-policy-merge.md) | RetryMode/Policy | P1/阶段 C；默认 Failover=现状；勿默认普通 429 换号 |
| [admin-ops-apis.md](./admin-ops-apis.md) | 运维 API | Stage A：pin test；可选 DELETE traces / check-url |
| [model-mappings-vs-custom.md](./model-mappings-vs-custom.md) | 模型映射 | 优先级 2；首波不做；空默认、不折叠 gpt |
| [provider-control-flow.md](./provider-control-flow.md) | 控制流 | 统一序；acquire available+cap；禁整盖 |

相关：`../prd.md` · `../design.md` · `../implement.md`
