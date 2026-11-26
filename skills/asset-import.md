---
id: asset-import
name: Import an asset
description: Bring an approved file into the game's assets/ with a provenance entry, keep candidates out of git, and check the manifest
requires:
  connectors: []
  rules: [assets-have-provenance, baselines-need-human]
summary: approved file → `forge asset import` (ai) or `forge asset add` (hand/library) → `forge asset check`; candidates stay in .forge-cache/.
---

## When to use
After the review desk approves an image, animation or sound, and whenever a
hand-made or library file enters the game.

## Steps
1. Confirm the desk decision is `approve` and `forge review apply` ran for it.
2. For an AI-made file, run `forge asset import <file>`. It processes the file
   into `repos/<game>/assets/processed/…` and writes its `assets/manifest.json`
   entry: spec card, tool, model, plan, prompt, seed, refs, licence, approval
   (`desk:<asset-name>-v<n>`), disclosure.
3. For a hand-made or library file, run `forge asset add <file>` and fill
   `source: hand|library` and the licence.
4. Run `forge asset check`. Fix every gap it reports.
5. Leave raw candidates in `.forge-cache/`; they are never committed. Make sure
   the processed file type is tracked by Git LFS (`git lfs ls-files` in the game
   repo lists it).

## Done when
- `forge asset check` passes, and the file is in LFS with a manifest entry.
