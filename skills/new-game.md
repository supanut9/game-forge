---
id: new-game
name: New game
description: 'Create a game repo with forge new-game, give it a review desk artifact, and open the D1 design gate as an awo requirement'
requires:
  connectors: []
  rules: [design-before-content, formats-are-schemas, record-every-run]
summary: '`forge new-game <slug> --engine phaser` (repo in games/, linked as repos/<slug>) → publish the review desk → write its URL to game.config.json → open D1.'
---

## When to use
Starting a new game in this workspace. Long form: `instructions/new-game.md`.

## Steps
1. Pick a short slug with the human (lowercase, dashes: `ember-run`).
2. From the workspace root run `forge new-game <slug> --engine phaser`. It:
   - copies `forge/game-skeletons/phaser-ts/` to `games/<slug>/` and makes it
     its own git repo with Git LFS set up;
   - runs `awo connect games/<slug>`, which links it as `repos/<slug>` and
     registers it in the manifest;
   - runs `awo test-command <slug> "bun x game verify"`.
   Work through `repos/<slug>` from now on. Check with `awo list`.
3. Install and prove the skeleton: in `repos/<slug>` run `bun install`, then
   `game verify --quick`. It must pass before anything else.
4. Make the review desk. With your **Artifact** tool publish
   `kit/desk/review-desk.html` as a **new** artifact (no `url`), with
   `capabilities: {"db": {}, "user": {}, "assets": {}}`, `icon: "review"` and a
   title like "<Game> review desk". Do not reuse another game's desk.
5. Put the returned URL in `repos/<slug>/game.config.json` as `reviewDesk`,
   run `forge spec-check repos/<slug>/game.config.json`, and commit it in the
   game repo.
6. Open D1:
   `awo req new --title "<Game> · D1 Pitch and references" --source "new-game"`.
   Copy the D1 checklist from `instructions/design-stage.md` into its
   `## Draft acceptance criteria`.
7. Record the run: `awo log add "created <slug>, desk <url>, opened D1 <R>"`.
8. Hand over to `game-designer`, who starts `design-interview`.

## Done when
- `awo list` shows `<slug>` present, and `game verify --quick` passes in it.
- `game.config.json` has the desk URL.
- The D1 requirement exists in intake.
