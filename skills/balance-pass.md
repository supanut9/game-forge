---
id: balance-pass
name: Balance pass
description: 'Sweep, change only data/, sweep again, and show the human a before/after table'
requires:
  connectors: []
  rules: [numbers-in-data, evidence-not-claims, ask-human-about-taste]
summary: '`game sweep` → change data/ only → `game sweep` again → before/after table for you.'
---

## When to use
Tuning difficulty, economy, drop rates, timings: anything the sweep metrics
(win rate, time to kill, gold curve) can show. Also after a feature to check it
did not break balance.

## Steps
1. Run `game sweep` (seed count from `sweep.seeds` in `game.config.json`, or
   `--seeds N`) and save the report as the "before".
2. Change numbers in `repos/<game>/data/` only. Stay inside the ranges
   `GAME.md` sets; anything outside is a question for the human.
3. Run `game sweep` with the same seeds as the "after".
4. Write a before/after table (metric, before, after, target) into the task
   note: `awo task event <T> note --message "…"`.
5. Have awo measure `bun x game verify` for the task.

## Done when
- The diff touches only `data/`.
- The table is in the task, and changes outside `GAME.md` ranges are waiting
  for the human.
