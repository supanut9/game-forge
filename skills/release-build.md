---
id: release-build
name: Release build
description: 'Ship a playtest build to itch.io through CI, wire the feedback key, and draft the store AI disclosure from the asset manifest'
requires:
  connectors: []
  rules: [assets-have-provenance, evidence-not-claims, human-approval-required]
summary: '`game verify` green → playtest.yml builds and uploads to itch.io with butler (BUTLER_API_KEY secret) → F8 feedback → traces/; `forge disclosure` for stores.'
---

## When to use
Sending a build to playtesters, and preparing store pages later. Long form:
`instructions/release.md`.

## Steps
1. Have awo measure `bun x game verify` for the release task and make sure
   `forge asset check` passes.
2. Check the game repo has `.github/workflows/verify.yml` (runs
   `game verify` on every push) and `playtest.yml` (builds with `bun run build`
   and uploads with itch.io's butler). Both come with the skeleton.
3. Ask the human to add `BUTLER_API_KEY` as a GitHub Actions secret on the game
   repo and to set the itch.io target (`user/game:channel`) the workflow uses.
   Never put the key in the repo, a file, or a log.
4. Trigger `playtest.yml` (tag or manual run, as the workflow defines) and
   watch it finish. The itch.io page stays restricted to playtesters.
5. Tell playtesters about the feedback key: **F8** saves a trace, a screenshot
   and a note. Collected files go into `repos/<game>/traces/` and start the
   `fix-bug` loop.
6. For a store release, run `forge disclosure` to draft the AI-content
   disclosure from `assets/manifest.json`. The human reviews and submits it.

## Done when
- The playtest build is on itch.io from a green CI run.
- Any disclosure draft is in the repo for the human to review.
