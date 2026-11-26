---
id: fix-bug
name: Fix a bug
description: Turn a bug report or playtest trace into a failing replay, make the smallest fix, keep the replay as a regression test
requires:
  connectors: []
  rules: [deterministic-core, evidence-not-claims, tests-must-pass]
summary: trace → `game replay` fails → snapshot/restore to the bad frame → smallest fix → replay passes and stays as a regression test.
---

## When to use
Any bug: seen by the human, by a playtester (feedback key F8 saves a trace,
screenshot and note), or by a failing check.

## Steps
1. Get the trace. Playtest reports land in `repos/<game>/traces/` as
   `trace/v1` JSON. If there is none, write a scenario that reproduces the bug.
2. Name it for the bug (`traces/bug-031.json`) and add an `expect:` block that
   states the correct result.
3. Run `game replay traces/bug-031.json`. It must fail. If it passes, the bug
   is not reproduced yet; do not fix anything.
4. Find the bad frame. Step to just before it (`game step <frames> --seed <s>`)
   and inspect with `game query`; scenarios can use `snapshot` and `restore`
   to jump there repeatedly.
5. Make the smallest fix. Rules stay deterministic; numbers stay in `data/`.
6. Run `game replay traces/bug-031.json` again; it passes. Keep the trace: it
   is now a regression test that `game verify` runs.
7. Have awo measure it:
   `awo task event <T> test --repo <game> --run "bun x game verify" --baseline`.

## Done when
- The replay failed before the fix and passes after it, and it is committed.
- awo holds a measured pass for the task.
