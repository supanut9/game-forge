---
id: build-loop
name: Build loop — one ticket at a time
description: Stage 2 — the eight-step feature workflow mapped onto awo requirement, goal and task, with game verify measured by awo
owner: gameplay-engineer
appliesTo: [GF-R, GF-G, GF-T]
summary: Build loop — ticket → teach-back → failing scenario → build → fast check → `game verify` measured by awo → playtest → ship.
---

Every feature follows the same eight steps. The `add-feature` skill holds the
short script; this is the long form. Example ticket: "Add a dash ability".

| step | who | awo object | output |
|---|---|---|---|
| 1 Ticket | human | requirement `GF-R#` | behaviour as checks, linked to a design file |
| 2 Teach-back + plan | agent | same requirement, then `awo req approve` | teach-back + plan in the requirement |
| 3 Failing test | agent | task `GF-T#` run | red scenario |
| 4 Build | agent | task run | code + data changes |
| 5 Fast check | hook | — | pass/fail after each edit |
| 6 Deep check | agent, awo | `awo task event … test` | measured verify, `reports/verify-summary.md` |
| 7 Playtest | human | `awo goal verdict` | approve, or notes |
| 8 Ship | agent | `awo task complete` | commit, run log, closed task |

## 1 · Write the ticket (human)
`awo req new --title "Dash"`. State the behaviour so the game can check it:
"moves 6 tiles in 8 frames, 60-frame cooldown (`design/02-feel.yaml`)".
"Feels snappy" is a playtest note, not a criterion. Link the approved design
file (rule: `design-before-content`).

## 2 · Read, teach back, plan (agent)
Read `AGENTS.md`, `repos/<game>/GAME.md`, the linked design files, the engine
skill from `game.config.json`, then the ticket. Run `teach-back`: two
examples, one non-example, `[ASSUMPTION]`s, and a plan (files that change,
numbers for `data/`, scenarios that prove it). `awo req propose <R>`.
The human runs `awo req approve <R>`. Tickets that touch feel or look, or
conflict with a design file, always wait here.

Then:
```
awo goal new --from <R> --policy strict
awo task new --goal <G> --name "Dash" --targets <game> --agent gameplay-engineer \
  --objective "…" --done-when "scenarios/dash.yaml passes" "game verify green"
awo task run <T>
```
Work in the worktree `awo task run` prints, never in `repos/<game>` directly.

## 3 · Write the failing test first
Add `scenarios/dash.yaml` (`scenario/v1`). Run `game test`; it must fail.

## 4 · Build
Rules in `src/core/` (rule: `deterministic-core`), numbers in
`data/abilities.json` (rule: `numbers-in-data`), visuals in `src/render/`.

## 5 · Fast check on every edit (automatic)
The `after-edit` hook runs `game test --fast` in the edited game and
`forge spec-check` on edited design files. A failure comes straight back.

## 6 · Deep check
```
awo task event <T> test --repo <game> --run "bun x game verify" --baseline
```
awo runs it and records the exit code: unit tests, scenarios, seed sweep,
smoke test of the real build, screenshots against baselines. The summary is in
`reports/verify-summary.md`. Then run `playtest-reviewer` as a separate run to
read the screenshots and add notes. Tie the pass to criteria with
`awo task evidence <T> --criterion <n> --kind test`.

## 7 · Playtest for feel (human)
Two minutes of play. "Too floaty" becomes a `data/` change or a new ticket.
The human gives the goal verdict: `awo goal verdict <G> --pass`, or `--gap`
for an in-scope fix. awo stops before the verdict, so the agent cannot grade
its own work.

## 8 · Ship
Commit with the ticket id (`create-commit`), then
`awo task complete <T> --summary "<verify summary>"`. Screenshot baselines
change only after the human approves the new look on the desk
(rule: `baselines-need-human`).

## Bugs
Bugs use the same shape with `fix-bug` in steps 3–4: the failing test is a
replay of the trace (`game replay traces/<bug>.json`), and it stays as a
regression test.

## Check ladder
Cheap checks first, eyes last; stop at the first failure.
1. Unit tests (seconds) · 2. Scenarios (seconds) · 3. Seed sweep (~1 min) ·
4. Smoke test (~1 min) · 5. Visual check (minutes) · 6. Human playtest.
Steps 1–2 run on every edit; 1–5 run in `game verify` and CI; 6 is the human.
`game verify --quick` skips the slow rungs for local loops; awo always
measures the full `game verify`.
