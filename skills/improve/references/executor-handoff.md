# Executor Handoff Guide

`/improve` separates **judgment** (capable advisor model) from **execution** (cheaper/faster executor model). This reference governs how plans are written for handoff and how `/improve execute <id|path>` orchestrates execution.

---

## Writing Plans That Cheaper Models Execute Reliably

Smaller and faster models fail when specs are vague, open-ended, or require broad repo exploration. Every plan MUST eliminate ambiguity:

1. **Exact Targets Up Front:** List every file to modify or create in frontmatter `targets` and repeat exact paths, line ranges, and symbol names inside **Implementation Steps**.
2. **Verbatim Before/After Shape:** Include short verified snippets of the current code so the executor immediately recognizes the edit site even if line numbers shift slightly.
3. **Explicit Non-Goals:** State what NOT to touch (e.g., *"Do not refactor sibling adapters or upgrade dependencies"*). This stops smaller models from rewriting unrelated files.
4. **Runnable Verification Gates:** Provide copy-pasteable commands from the repo (`npm test`, `pytest -k ...`, `cargo test ...`) and state the expected passing condition.
5. **Single-PR Sizing:** Keep each plan focused on one cohesive change (`XS`, `S`, or `M` effort). Split `XL` initiatives into sequential plans connected via `depends_on`.

---

## Executing a Plan (`/improve execute <id|path>`)

When the user explicitly asks to execute a plan:

1. **Validate First:**
   Run `node <skill_dir>/scripts/plans.mjs validate ./plans` and check `depends_on` in the target plan's frontmatter to confirm prerequisites are `done`.
2. **Mark In Progress:**
   Run `node <skill_dir>/scripts/plans.mjs set-status <id> in_progress ./plans`.
3. **Dispatch to a Cheaper Executor:**
   - **In Antigravity:** Invoke a subagent using `invoke_subagent` with `TypeName: "self"` (or an execution-capable subagent) and `Model: "flash"` (or `"flash_lite"` for `XS`/`S` mechanical edits). Pass the full plan path and instruct it to:
     - Read the plan file completely before editing.
     - Implement strictly within **Scope & Non-Goals**.
     - Run every command listed in **Verification** and fix any failures within scope.
     - Report exact modified files, test commands run, and observed output.
   - **In Multi-Plan Runs:** When executing independent plans in parallel (`depends_on: []`), use isolated workspaces (`Workspace: "share"` or `"branch"`, or Antigravity `swarm` with `workspace: "share"`).
   - **In External Agents (Claude Code / Codex / Cursor / Manual):** Hand the user or worker agent the self-contained prompt:
     > Read `plans/NNN-slug.md` and implement it strictly within its Scope & Non-Goals. Run all Verification commands and verify every Acceptance Criteria item before finishing.
4. **Independent Review & Reconciliation:**
   - Review the executor's changed files (`git diff`) and confirm every **Acceptance Criteria** checkbox passes without relaxed assertions or skipped tests.
   - If satisfied, check off `- [x]` items in the plan file and run:
     ```bash
     node <skill_dir>/scripts/plans.mjs set-status <id> done ./plans
     ```
   - If blocked by external dependencies or failing prerequisites, run `set-status <id> blocked` and document the blocker clearly inside the plan.
