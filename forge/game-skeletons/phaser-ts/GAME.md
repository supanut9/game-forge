---
format: game/v1      # do not change; spec-check picks the schema from it
status: draft        # draft | proposed | approved — you (the human) own this file
name: __GAME_NAME__
engine: phaser       # phaser | godot (must match game.config.json)
design: design/      # where the detailed design files live
---
# __GAME_NAME__

<!-- One page. The agent checks every plan against it. Details live in design/.
     The text below describes the starter toy that forge new-game copied in. Replace it in D1 (design-interview). -->

## Pitch
A tiny side-view runner: dash and jump across platforms to collect ten embers. (Starter toy — replace with your pitch from design/00-pitch.md.)

## Pillars
1. Tight controls — jump and dash numbers come from design/02-feel.yaml and tests hold them.
2. Readable at a glance — flat shapes, one accent color for things you can collect.
3. Fast to tune — every number lives in data/ and has a dev-panel slider.

## Core loop
run → jump / dash to a platform → collect ember → next ember spawns → collect 10 → win

## Invariants
- A jump reaches jump.height_tiles at jump.time_to_apex_s (scenarios/jump.yaml).
- Dash moves dash.distance_tiles, then waits dash.cooldown_frames; no dash in the air unless dash.air (scenarios/dash.yaml).
- Touching an ember collects it exactly once (scenarios/collect.yaml).
- Same seed + same inputs = same game (test/core.test.ts).
- The sweep bot can win level_1 on almost every seed (game sweep).

## Out of scope
- Enemies, combat and damage (only falling out of the level costs a heart)
- Art, audio, menus, save games
- Mobile / touch controls

## Art direction
Placeholder shapes only: dark blue-grey night (#10141f), steel-blue player, ember orange (#ff9a3d) for pickups.
Full version: design/style/style-bible.md (D4).
