---
id: release
name: Release — from commit to players
description: How a build reaches players — verify on every push, playtest builds to itch.io with butler, the F8 feedback key, and the store disclosure later
owner: release-engineer
appliesTo: [GF-T]
summary: Release — verify.yml on every push → playtest.yml uploads to itch.io with butler (BUTLER_API_KEY secret) → F8 feedback → traces/ → bug loop; Steam later with `forge disclosure`.
---

```
verify.yml (every push) → playtest.yml (build + butler) → restricted itch.io page
  → playtesters press F8 → trace + screenshot + note → traces/ → fix-bug → …
  → Steam (later): AI disclosure drafted from assets/manifest.json
```

## CI in each game repo
Both workflows come with the skeleton in `.github/workflows/`.
- **verify.yml** — runs on every push: `bun install`, then `game verify`
  (and `forge spec-check --all`, `forge asset check`). It caches Git LFS files
  so pushes do not use up the LFS download allowance.
- **playtest.yml** — builds with `bun run build` and uploads the web build to
  itch.io with butler (`butler push <dir> <user>/<game>:<channel>`).

## Secrets
- `BUTLER_API_KEY` is a GitHub Actions secret on the game repo, added by the
  human (`gh secret set BUTLER_API_KEY` or the repo settings page). Never in
  the repo, a file, a log or a commit.
- Later store upload keys follow the same rule.

## Playtest feedback
The dev panel's feedback key **F8** saves the input trace (`trace/v1`), a
screenshot and the player's note. Collected reports go into
`repos/<game>/traces/`. Each one starts the bug loop (`fix-bug`): the trace
becomes a failing replay, then a regression test.

## Steam (later)
Steam's upload tooling is not designed yet; it gets designed when a game is
close to release. What exists now: `forge disclosure` drafts the AI-content
disclosure (art, audio, text the player sees, not coding tools) from
`assets/manifest.json`. It refuses to draft while `forge asset check` reports
gaps. The human reviews and submits it.

## Steps (skill `release-build`)
1. awo-measured `bun x game verify` pass on the release task;
   `forge asset check` clean.
2. Human adds `BUTLER_API_KEY` and confirms the itch.io target.
3. Run `playtest.yml`; confirm the upload.
4. Share the restricted itch.io page with playtesters; tell them about F8.
5. Merge authority and store submission stay with the human (rule:
   `human-approval-required`).
