---
id: deterministic-core
name: The game core is deterministic
appliesTo: [task_execution, review]
severity: required
summary: no Math.random, Date.now, setTimeout or rendering in a game's `src/core/` — use `ctx.rng` and `ctx.frame`; same seed + same inputs must give the same state.
---

Game rules live in `repos/<game>/src/core/`. That code is a function: given a
seed, a level and a list of inputs, it always produces the same state. This is
what makes every test the agent runs trustworthy.

## What is not allowed in `src/core/`
- `Math.random()`. Use `ctx.rng` (`next()`, `int(min, max)`, `pick(list)`).
- `Date.now()`, `performance.now()`, `new Date()`. Use `ctx.frame` and the
  fixed `ctx.dt` (`fixedDt` in the GameDefinition, for example `1/60`).
- `setTimeout`, `setInterval`, `requestAnimationFrame`, promises that wait on
  time. Count frames instead.
- Imports from the engine or the renderer (`phaser`, `src/render/`, `src/ui/`).
  Rendering reads the state; it never changes it.
- Iterating over objects whose key order depends on insertion from outside the
  core. Sort before you rely on order.

## Why
Without this, the same test passes and then fails on the next run, and the agent
"fixes" bugs that do not exist.

## How it is checked
- `game test` and `game verify` run the scenarios headless through the ts-core
  adapter. A scenario that gives a different result for the same seed fails.
- The kit's determinism check runs the same seed twice and compares the JSON
  state. Reproduce it by hand with `game step 600 --seed 7`, run twice; the two
  outputs must be byte-identical.
- The `after-edit` hook (`forge/hooks/after-edit.sh`) runs `game test --fast`
  after every edit under `repos/<game>/src/**`.
- Reviewers grep the diff: `grep -rnE "Math\.random|Date\.now|setTimeout|setInterval" repos/<game>/src/core`
  must print nothing.
