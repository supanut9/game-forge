---
id: add-feature
name: Add a feature
description: The eight-step build loop — ticket, teach-back, failing scenario, build, fast check, deep check, playtest, ship — mapped onto awo requirement, goal and task
requires:
  connectors: []
  rules: [teach-back-before-build, deterministic-core, numbers-in-data, evidence-not-claims, tests-must-pass, design-before-content]
summary: ticket → teach-back → failing scenario → build (core/data/render) → hook fast check → `game verify` measured by awo → your playtest → ship.
---

## When to use
Every gameplay feature in production (after the design gates), and every
build inside the vertical slice. The long form is
`instructions/build-loop.md`.

## Steps
1. **Ticket** (human). An awo requirement that links the approved design file
   and states the behaviour as checks
   ("moves 6 tiles in 8 frames, 60-frame cooldown — `02-feel.yaml`").
2. **Teach-back and plan** (agent). Read `AGENTS.md`, `repos/<game>/GAME.md`,
   the linked design files, the engine skill named in `game.config.json`
   (`engine-phaser`), then the ticket. Run `teach-back`. After
   `awo req approve <R>`: `awo goal new --from <R>`, then add the task:
   `awo task new --goal <G> --name "…" --targets <game> --objective "…" --done-when "…"`,
   and `awo task run <T>`. Work in the worktree it prints.
3. **Failing test first.** Add `scenarios/<feature>.yaml` (format
   `scenario/v1`). Run `game test`. It must fail. A test that passes before the
   code exists is not testing anything.
4. **Build.** Rules in `src/core/` (no `Math.random`, `Date.now`, timers),
   numbers in `data/`, visuals in `src/render/`.
5. **Fast check** (automatic). The `after-edit` hook runs `game test --fast`
   after each edit under `src/`. Fix red right away.
6. **Deep check.** Have awo measure the full ladder:
   `awo task event <T> test --repo <game> --run "bun x game verify" --baseline`.
   It runs unit tests, scenarios, the seed sweep, the smoke test and the
   screenshot comparison and writes `reports/verify-summary.md`. Then a
   separate `playtest-reviewer` run reads the screenshots and writes notes.
7. **Playtest** (human). Ask for two minutes of play. A note like "too floaty"
   becomes a number change in `data/` or a new ticket.
8. **Ship.** Commit with the ticket id (`create-commit`), paste the verify
   summary into `awo task complete <T> --summary "…"`. New screenshot baselines
   only after the human approves them on the desk.

## Done when
- The new scenario failed before the change and passes after it.
- awo holds a measured pass of `bun x game verify` for the task.
- The human's playtest note is recorded, and the task is closed.
