# Bootstrap Task: Fill Project Development Guidelines

**Status**: Specs filled from real kiro-rs codebase (2026-08-03).

---

## Status

- [x] Analyze repository architecture (Rust binary + admin-ui)
- [x] Fill backend guidelines (structure, persistence, errors, logging, quality, anthropic, scheduling)
- [x] Add frontend guidelines
- [x] Add architecture + refresh guides
- [x] Remove template placeholders / non-applicable database template
- [x] Verify no `To be filled` placeholders remain

---

## Spec tree (final)

```
.trellis/spec/
├── index.md
├── architecture.md
├── backend/
│   ├── index.md
│   ├── directory-structure.md
│   ├── persistence-guidelines.md   # replaced database-guidelines
│   ├── error-handling.md
│   ├── logging-guidelines.md
│   ├── quality-guidelines.md
│   ├── anthropic-layer.md
│   └── credential-scheduling.md
├── frontend/
│   ├── index.md
│   ├── directory-structure.md
│   ├── api-and-state.md
│   └── quality-guidelines.md
└── guides/
    ├── index.md
    ├── code-reuse-thinking-guide.md
    └── cross-layer-thinking-guide.md
```

---

## Completion

When the developer is satisfied:

```bash
python ./.trellis/scripts/task.py finish
python ./.trellis/scripts/task.py archive 00-bootstrap-guidelines
```

Do not archive automatically unless the user asks — they may want to review the specs first.
