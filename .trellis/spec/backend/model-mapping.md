# Model Mapping (请求时模型名转发)

> Module: `src/admin/model_mapping.rs`  
> Apply: `src/anthropic/handlers.rs` (`apply_model_mapping`)  
> Admin routes: `/api/admin/model-mappings`  
> UI: `admin-ui` topbar `ModelMappingsDialog`

---

## Scenario: 请求时源模型名 → 目标模型名

### 1. Scope / Trigger

- Trigger: 客户端用非上游模型名（如 Codex/`gpt-5.5`）请求，需透明改写为 Kiro/Claude 实际模型名。
- Cross-layer: Admin UI 写表 → `model_mappings.json` → `AppState.model_mappings` → `post_messages` 改写 `payload.model`。
- **不是** `config.custom_models` / `map_model`：后者参与 `/v1/models` 与别名元数据；模型映射**源名不出现在** `/v1/models`。

### 2. Signatures

**Manager** (`ModelMappingManager`):

| Method | Behavior |
|--------|----------|
| `load(path)` | 文件不存在 → **空表**，不预置、不落盘 |
| `resolve(model) -> Option<String>` | 源名 trim + 小写匹配 |
| `list() -> Vec<ModelMapping>` | 按源名排序 |
| `upsert(source, target)` | 空串拒绝；写盘 |
| `remove(source) -> bool` | 大小写不敏感 |
| `replace_all(Vec)` | 整表替换；空 source/target 跳过 |

**Admin HTTP**:

| Method | Path | Body / notes |
|--------|------|----------------|
| GET | `/api/admin/model-mappings` | → `{ total, mappings: [{source,target}] }` |
| POST | `/api/admin/model-mappings` | `{ source, target }` → 单条或 400 |
| PUT | `/api/admin/model-mappings` | `{ mappings: [...] }` → 列表 |
| DELETE | `/api/admin/model-mappings/{source}` | source 需 `encodeURIComponent` |

**Apply**:

```rust
// post_messages / post_messages_cc 入口尽早调用
fn apply_model_mapping(state: &AppState, model: &mut String);
```

OpenAI Chat Completions / Responses **复用** `post_messages`，不必在 `openai.rs` 再写一遍（与参考仓独立 OpenAI 路径不同）。

### 3. Contracts

**Persist**: `model_mappings.json`（与 credentials 同目录，`default_path_in`）。

**JSON 实体**:

```json
[{ "source": "gpt-5.5", "target": "claude-opus-4.8" }]
```

serde `rename_all = "camelCase"`。

**共享**: `SharedModelMappingManager = Arc<ModelMappingManager>` 同时注入：

- `AdminState.model_mappings`
- `AppState.model_mappings: Option<...>`（`with_model_mappings`）

**产品约束（相对参考仓）**:

- **默认空表**：禁止在 `load` 时 seed `DEFAULT_MAPPINGS`（避免无意 gpt→claude 折叠）。
- 匹配大小写不敏感；存储保留用户输入的原始大小写。

### 4. Validation & Error Matrix

| Condition | Result |
|-----------|--------|
| source/target 空或纯空白 | upsert → 400 `invalid_request` |
| 文件缺失 | 空表，OK |
| 文件损坏 | `main` warn + `ModelMappingManager::new()` 空兜底 |
| resolve 未命中 | 不改写 model |
| DELETE 不存在的 source | `{ success: true, removed: false }` |

### 5. Good / Base / Bad Cases

- **Good**: 配置 `gpt-5.5`→`claude-sonnet-4-6` 后，OpenAI 客户端 `model: "GPT-5.5"` 上游实际用 sonnet。
- **Base**: 无映射文件；所有请求 model 原样透传。
- **Bad**: 启动时写入默认 gpt 折叠；或只在 OpenAI 路径映射而 Anthropic 路径遗漏（当前统一走 `post_messages`）。

### 6. Tests Required

- `model_mapping.rs` unit: case-insensitive resolve、upsert 空串、remove、replace_all、load 无文件不落盘。
- 接线冒烟（有 cargo 时）: Admin list/upsert + 一次 `/v1/messages` 日志出现「模型映射命中」。

### 7. Wrong vs Correct

#### Wrong

```rust
// load 时预置 DEFAULT_MAPPINGS 并自动写盘
if !path.exists() {
    seed_defaults_and_save();
}
```

#### Correct

```rust
if !path.exists() {
    return Ok(Self { entries: empty, path: Some(path) }); // 不落盘
}
// 用户 Admin upsert 后才 save
```

---

## Anti-patterns

- 把映射源名塞进 `/v1/models` 列表
- 与 `custom_models` 混用同一张表
- 在 handler 里直接 `fs::write` 映射文件
- 在 `post_messages` 之后、usage hook 用「改写前」model 做 hook，却用「改写后」调上游却不同步（当前 apply 在 hook 之前，usage 记目标名）

---

## Reference

- `src/admin/model_mapping.rs`, `handlers` list/upsert/replace/delete
- `src/main.rs` load + inject AdminState / anthropic router
- `admin-ui/src/api/model-mappings.ts`, `hooks/use-model-mappings.ts`, `components/model-mappings-dialog.tsx`
