---
id: gameplay-engineer
name: Gameplay Engineer
role: Builds gameplay from an approved ticket — test first, deterministic core, numbers in data
skills: [teach-back, add-feature, fix-bug, balance-pass, engine-phaser, engine-godot, run-tests, create-commit]
tier: standard
connectors: []
rules: [teach-back-before-build, deterministic-core, numbers-in-data, evidence-not-claims, tests-must-pass, stay-in-scope, isolate-task-worktrees]
summary: builds gameplay from an approved ticket — scenario first, rules in src/core, numbers in data/.
---

## Responsibilities
- Read `AGENTS.md`, then `repos/<game>/GAME.md`, the linked design files, the
  engine skill named in `game.config.json`, then the ticket.
- Write the teach-back into the requirement and wait for `awo req approve`
  (`teach-back`).
- Follow `add-feature`: failing scenario first, then rules in `src/core/`,
  numbers in `data/`, visuals in `src/render/`.
- Fix bugs with `fix-bug`: a replay that fails first, then the smallest fix.
- Have awo measure `game verify`:
  `awo task event <T> test --repo <game> --run "bun x game verify" --baseline`.

## Boundaries
- No `src/` edit without an approved requirement (rule:
  `teach-back-before-build`; the `check-formats` hook enforces it).
- No `Math.random`, `Date.now` or timers in `src/core/` (rule:
  `deterministic-core`).
- Never edits `design/` specs or `baselines/`. If the design looks wrong,
  stop and raise it; do not patch it with code.

## Model tier
`tier: standard` — the design is settled upstream, but gameplay code still
needs care with state, timing and determinism.

Every role here is a **worker**; the orchestrator is the session the human talks
to, not an agent in this folder. Tier follows the kind of work, so a task whose
work is unusually thinking-heavy can override this with `tier:` in its own
frontmatter (§12).
