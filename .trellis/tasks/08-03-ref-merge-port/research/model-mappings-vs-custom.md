# model_mappings vs custom_models

## 1. 数据与生命周期

| | 参考 model_mappings | 当前 custom_models |
|--|---------------------|-------------------|
| 存储 | `model_mappings.json` | `config.json` → `customModels[]` |
| 结构 | `{source, target}` | id/backendId/displayName/window/maxTokens/reasoning/ownedBy |
| 热更新 | Admin CRUD + RwLock | 启动 `OnceLock`，改配置需重启 |
| 默认种子 | gpt-5.5/5.4 → claude-opus-4.8 | 空 Vec |

## 2. Apply 点

**参考**：
- 仅 OpenAI 入口 `apply_model_mapping`（`openai/handlers.rs`）  
- 之后 `openai_model_to_kiro_model`：未映射的 gpt/o1/o3/o4/codex* → `DEFAULT_OPENAI_COMPAT_MODEL`（claude-sonnet-4.5）  
- Anthropic `/v1/messages`：**不读** mappings，只 `map_model`  

**当前**：
- OpenAI 在 `anthropic/openai.rs` + `responses.rs`，model 进 MessagesRequest 后走统一 `map_model`  
- `map_model`（converter.rs:280+）：invalid 拒 → **custom_models::lookup** → normalize Claude / **passthrough**  
- **无** gpt 全量折叠  

## 3. `/v1/models` 哲学

| 系统 | 源名是否列表化 |
|------|----------------|
| model_mappings | **否**（隐蔽转发） |
| custom_models | **是**（可选别名） |
| 动态发现 | 上游真实模型 |

合并时列表聚合：**永不**并入 mapping 源。

## 4. gpt 透传冲突（关键）

当前已支持 **gpt-5.6 族原生透传** + 272K context 启发式。  
若原样合并参考默认种子 + `openai_model_to_kiro_model`：
- 假 gpt 名被折成 Claude  
- 真 gpt 上游模型被误改写  

**强制建议**：
- 默认 mapping 表 **空**  
- **不移植** `openai_model_to_kiro_model` 全量折叠  

## 5. 双表优先级（若并存）

```
mappings.resolve  >  custom_models.lookup  >  normalize_claude  >  passthrough
```

## 6. 默认种子策略

- 生产默认：**[]**  
- 文档可给示例，不写进首次自动创建文件（或写注释示例）  

## 7. 优先级为何低（2/5）

- 别名+元数据+列表已由 custom_models 覆盖  
- 动态发现 + passthrough 覆盖新模型  
- 差异化仅：热改、源名隐藏、Codex 假名  
- 无明确 Codex/热改需求时 **ROI 低于 fallback/retry**  

## 8. 移植清单与工作量

- 新建 `admin/model_mapping.rs`（可几乎原样）  
- AdminState / router / handlers / types  
- main load  
- OpenAI apply **或** 注入 map_model（推荐后者求全协议一致，但要 RwLock 全局）  
- admin-ui dialog  
- **工作量 M**；UI 另 S  

## 9. 验收用例（若实现）

- custom 别名仍在 `/v1/models` 且 map 命中  
- mapping 源不在列表  
- 无 mapping 时 `gpt-5.6-*` 透传  
- 显式 mapping 只改请求  
- 双表同名优先级符合文档  

## 建议

**首波不做**；记入 Phase D。有 Codex 热改诉求再开子任务。  
