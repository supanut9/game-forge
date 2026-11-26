---
id: numbers-in-data
name: Tunable numbers live in data/
appliesTo: [task_execution, review]
severity: required
summary: speeds, costs, timings, HP and every other tunable number go in the game's `data/` files (read via `ctx.data`), never as literals in `src/`; balance passes touch only `data/`.
---

Every number someone might want to tune lives in `repos/<game>/data/*.json` or
`*.yaml`. Code reads it from `ctx.data.<file>.<key>`. Each entry points back to
the design file it came from (for example `02-feel.yaml` or a spec card).

## Allowed in code
- Structural constants: `0`, `1`, `-1`, array indexes, `2` in `x / 2`.
- Unit conversions that never change (`1000` ms per second).

Everything else (jump height, dash distance, cooldown frames, damage, drop
rates, prices, spawn counts) is data.

## Why
A balance change becomes a one-line data edit that a seed sweep can compare
before and after. You can tune without reading code.

## How it is checked
- Code review: a new literal in `src/core/` that is not structural is a finding.
- `balance-pass` changes only `data/`; its diff must contain no `src/` files.
- Scenario tests read the design numbers directly (for example `02-feel.yaml`),
  so a hard-coded value that drifts from the data makes `game test` fail.
- `forge spec-check` validates design files that feed `data/` against
  `forge/schemas/`.
