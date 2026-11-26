---
id: new-game
name: New game — from template to D1
description: How a new game gets its own repo, review desk and first design gate
owner: game-designer
appliesTo: [GF-R]
summary: New game — `forge new-game <slug> --engine phaser` makes games/<slug> (own git repo, LFS), links it as repos/<slug>, declares its test command; then a review desk and the D1 requirement.
---

## Where games live
- Each game is its **own git repo** at `games/<slug>/`, with its own history,
  releases and LFS storage. It can be private.
- `awo connect games/<slug>` links it into the workspace as `repos/<slug>` and
  registers it in `.workspace/manifest.json`. Agents always work through
  `repos/<slug>` (task worktrees go under `repos/.worktrees/<slug>/`).
- Both `games/` and `repos/` are gitignored in the hub, so no game ends up in
  the template's history.

## What `forge new-game <slug> --engine phaser` does
1. Copies `forge/game-skeletons/phaser-ts/` to `games/<slug>/`: `GAME.md`,
   `AGENTS.md`, `game.config.json`, `src/core`, `src/render`, `src/ui`,
   `data/`, `design/`, `scenarios/` with one passing scenario,
   `.gitattributes` for LFS, and `.github/workflows/{verify,playtest}.yml`.
2. `git init`, `git lfs install`, first commit.
3. `awo connect games/<slug>` → `repos/<slug>`.
4. `awo test-command <slug> "bun x game verify"`, so awo knows how the game
   proves itself.

`--link-kit` links the local `kit/` instead of the npm package (for working on
the kit itself).

## What the agent does next (skill `new-game`)
1. `bun install` in `repos/<slug>`, then `game verify --quick` — must pass.
2. Publish `kit/desk/review-desk.html` as a new artifact with capabilities
   `db`, `user` and `assets`; write its URL into `game.config.json` as
   `reviewDesk`; commit in the game repo.
3. `awo req new --title "<Game> · D1 Pitch and references"` with the D1
   checklist from `design-stage` as its criteria.
4. `awo log add` the run, then hand over to `game-designer` for
   `design-interview`.

## Engines
`--engine phaser` is the only working engine in v1. `godot` is experimental:
no skeleton and no adapter yet (see `engine-godot`).
