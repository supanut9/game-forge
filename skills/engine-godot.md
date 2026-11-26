---
id: engine-godot
name: Engine · Godot (experimental)
description: Placeholder engine skill for Godot games — the Godot adapter is not built in Game Forge v1; what to do until it is
requires:
  connectors: []
  rules: [deterministic-core, ask-human-about-taste]
summary: EXPERIMENTAL — the Godot adapter is not built in v1; `game` commands will not work on a Godot game. Use Phaser, or plan the adapter as its own goal.
---

## When to use
Only when a game's `game.config.json` says `"engine": "godot"`, or the human
asks for Godot at D1.

## Status
Experimental. Game Forge v1 ships only the `ts-core` adapter. There is no
Godot skeleton and no Godot adapter, so `game test`, `game verify`,
`game replay` and the hooks cannot drive a Godot game yet.

## Steps
1. Tell the human plainly: Godot is not supported in v1. Recommend Phaser + TS
   for browser, puzzle, card, roguelike and turn-based games.
2. If the human still wants Godot, do not hand-roll test tooling inside the
   game. Open a requirement for the adapter instead
   (`awo req new --title "Godot adapter for game-forge kit"`). The planned
   shape: an autoload addon that answers the same Game Control Protocol
   (hello, reset, step, getState, query, snapshot, restore, replay,
   screenshot) over a local socket.
3. Known traps to design for: headless Godot runs can exit 0 on failure, so
   the adapter must report results itself; there is no rendering in headless
   mode, so screenshots need a windowed run.

## Done when
- The human has chosen Phaser, or an adapter requirement exists and the game
  waits on it.
