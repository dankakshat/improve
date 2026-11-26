---
id: "{{ID}}"
title: "{{TITLE}}"
status: open
priority: {{PRIORITY}}
effort: {{EFFORT}}
category: {{CATEGORY}}
targets:
  - path/to/target/file
depends_on: []
---

# {{ID}}: {{TITLE}}

## Context & Evidence

Describe the exact problem, why it matters, and what you directly observed in the repository.

- **Observed at:** `path/to/target/file#L10-L35` (`symbolName`)
- **Impact:** Explain the concrete failure mode, performance cost, or security risk.

```text
Paste a short verified excerpt from the target file so an executor with zero
prior context can immediately recognize the code to change.
```

## Scope & Non-Goals

### In Scope
- Specific change 1
- Specific unit or integration test update

### Out of Scope (Do Not Touch)
- Do not refactor unrelated modules or change public signatures outside `targets`.
- Do not upgrade dependencies or modify global formatting configs.

## Implementation Steps

1. Open `path/to/target/file` and update `symbolName` to ...
2. Add or update unit tests in `path/to/target.test` covering ...
3. Keep all existing error semantics and exports intact unless explicitly listed above.

## Verification

Run these commands after all edits and confirm every check passes cleanly:

```bash
# Replace with exact verified repo commands
npm test
```

## Acceptance Criteria

- [ ] Root cause described in **Context & Evidence** is resolved in `path/to/target/file`.
- [ ] Regression test covers both the primary path and edge/failure cases.
- [ ] All commands in **Verification** pass with zero skipped or weakened assertions.
