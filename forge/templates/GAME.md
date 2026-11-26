---
format: game/v1      # do not change; spec-check picks the schema from it
status: draft        # draft | proposed | approved — you (the human) own this file
name: __GAME_NAME__
engine: phaser       # phaser | godot (must match game.config.json)
design: design/      # where the detailed design files live
---
# __GAME_NAME__

<!-- One page. The agent checks every plan against it. Details live in design/. -->

## Pitch
<!-- One sentence: the player fantasy. Full version: design/00-pitch.md -->
TODO

## Pillars
<!-- Three pillars that decide ties, in priority order. Ids match design/01-loop.md. -->
1. TODO
2. TODO
3. TODO

## Core loop
<!-- verb → verb → verb, e.g. run → collect embers → upgrade → die → run -->
TODO

## Invariants
<!-- Things that are always true. Each one becomes a test (scenario or sweep). -->
- TODO

## Out of scope
<!-- What this game will not have. Saying no here saves weeks later. -->
- TODO

## Art direction
<!-- Palette file, 3 reference images, sprite size. Full version: design/style/style-bible.md -->
TODO
