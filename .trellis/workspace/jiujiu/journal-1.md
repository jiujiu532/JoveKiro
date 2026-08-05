# Journal - jiujiu (Part 1)

> AI development session journal
> Started: 2026-08-03

---


## 2026-08-03 A+B+C
- 完成 pin test / fallback_chain+runtime / RetryPolicy Admin 接线
- 本地 commit 6a52713；本机无 cargo，未跑 cargo test
- 未 push
## 2026-08-03 review fix
- commit 51fee7a: heal recompute acquire budget; pin origin+timeout; MCP cooldown guard; set_retry_policy 400/500; MCP scope note


## Session 1: 参考仓 A+B+C + 测试响应 + 模型映射

**Date**: 2026-08-03
**Task**: 参考仓 A+B+C + 测试响应 + 模型映射
**Branch**: `main`

### Summary

移植 pin 测/endpoint fallback/RetryPolicy；审查修 acquire 自愈预算与 retry 400/500；Admin UI 测试响应；模型映射空默认 + post_messages 改写 + topbar；code-spec 同步

### Git Commits

| Hash | Message |
|------|---------|
| `6a52713` | (see git log) |
| `51fee7a` | (see git log) |
| `0ec1d8b` | (see git log) |
| `53c80ce` | (see git log) |

### Status

[OK] **Completed**


## Session 2: 完成账号治理 P0-P2

**Date**: 2026-08-05
**Task**: 完成账号治理 P0-P2
**Branch**: `main`

### Summary

实现测试响应分类与处置、凭据生命周期回收站、默认关闭的 hygiene 调度、导入批次治理及 Admin UI；补齐重登、Token reload、force refresh 与 purge 的生命周期门禁，并更新跨层 code-spec。

### Git Commits

| Hash | Message |
|------|---------|
| `704ede0` | (see git log) |

### Status

[OK] **Completed**


## Session 3: 账号治理安全热修与 0.5.1 发布

**Date**: 2026-08-05
**Task**: 账号治理安全热修与 0.5.1 发布
**Branch**: `main`

### Summary

完成 C1-C3/M1-M2 安全热修并提交 f77bba1；版本升至 0.5.1，更新 CHANGELOG 与中英文 README；归档 governance-safety-hotfix，准备 push 与 v0.5.1 release。

### Git Commits

| Hash | Message |
|------|---------|
| `f77bba1` | (see git log) |
| `ea0993a` | (see git log) |

### Status

[OK] **Completed**
