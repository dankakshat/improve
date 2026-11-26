# improve

An agent skill that audits any codebase and writes self-contained implementation plans for other agents to execute.

The idea: use your most capable model for the part where intelligence compounds — understanding the codebase, judging what's worth doing, writing the spec — and hand execution to cheaper models. The skill never implements anything itself during auditing. **The plan is the product.**

```text
you          -> /improve                 (capable model, advises)
plans/       -> 001-fix-n-plus-one.md    (self-contained specs)
other agent  -> implements, tests, ships (cheaper model, executes)
```

## How It Works

1. **Recon (Read-Only):** Maps the tech stack, directory boundaries, entry points, and exact test/lint/build commands in the repository.
2. **Parallel Audit:** Evaluates the repository across 9 engineering tracks (correctness, security, performance, reliability, tests, architecture, dependencies, DX, documentation).
3. **Vet & Prioritize:** Re-reads every cited file and symbol to eliminate false positives, then ranks findings by impact vs. effort.
4. **Plan Generation:** Writes standalone Markdown specs under `plans/NNN-slug.md` plus a synchronized backlog index at `plans/README.md`.
5. **Cheap-Model Execution:** Any smaller/faster agent (or human) picks up a plan file with zero prior context, implements within explicit scope boundaries, runs the verification gates, and ships.

## Commands / Modes

| Mode | Purpose |
| :--- | :--- |
| `/improve` | Full repository audit, ranked findings table, and self-contained plans in `plans/`. |
| `/improve quick` | Fast pass targeting hotspots, entry points, and recent git churn. |
| `/improve deep` | Exhaustive package-by-package audit across all 9 tracks. |
| `/improve branch` | Diff-scoped audit reviewing changes introduced on the current git branch. |
| `/improve plan <goal>` | Skip general auditing and write a self-contained spec for a specific goal. |
| `/improve execute <id>` | Hand off a specific plan (e.g., `001`) to a faster/cheaper executor subagent and verify its acceptance criteria. |
| `/improve reconcile` | Check `plans/` against current code and git history, retire/close done plans, and rebuild `plans/README.md`. |

## Installation

### In Antigravity
- **Workspace-local:** Open this folder as your workspace (`.agents/skills.json` automatically registers `skills/improve`), or copy `skills/improve/` into `<project>/.agents/skills/improve/`.
- **Global (all projects):** Copy `skills/improve/` into `~/.gemini/config/skills/improve/`.

### With Agent Skills CLI
Works in any agent supporting the open [Agent Skills](https://agentskills.io) format:

```bash
npx skills add dankakshat/improve
```

## Project Structure

```text
improve/
├── .agents/skills.json                 # Antigravity workspace discovery config
├── package.json
├── skills/
│   └── improve/
│       ├── SKILL.md                    # Core Agent Skill instructions & rules
│       ├── assets/
│       │   ├── plan-template.md        # Canonical self-contained plan template
│       │   └── index-template.md       # Canonical plans/README.md template
│       ├── examples/
│       │   └── 001-fix-n-plus-one.md   # Reference implementation plan
│       ├── references/
│       │   ├── audit-tracks.md         # 9-track engineering audit checklist
│       │   └── executor-handoff.md     # Guidance for dispatching to cheaper models
│       └── scripts/
│           └── plans.mjs               # Zero-dependency plan scaffold/validate/index CLI
└── tests/
    └── plans.test.mjs                  # Automated test suite (node --test)
```

## Plan Helper CLI (`plans.mjs`)

Requires Node.js >= 20 (zero external dependencies):

```bash
# Initialize plans/ directory with plans/README.md
node skills/improve/scripts/plans.mjs init ./plans

# Get next sequential plan ID (e.g., 001)
node skills/improve/scripts/plans.mjs next-id ./plans

# Scaffold a new plan from the canonical template
node skills/improve/scripts/plans.mjs create --title "Fix N+1 user query" --category performance --priority P1 --effort S --dir ./plans

# Validate frontmatter, required sections, checkboxes, and secret leaks
node skills/improve/scripts/plans.mjs validate ./plans

# Regenerate plans/README.md index table from plan files
node skills/improve/scripts/plans.mjs index ./plans

# Check backlog status (supports --json)
node skills/improve/scripts/plans.mjs status ./plans --json

# Update a plan's status and refresh plans/README.md
node skills/improve/scripts/plans.mjs set-status 001 done ./plans
```

## Running Tests

```bash
npm test
npm run validate:examples
```
