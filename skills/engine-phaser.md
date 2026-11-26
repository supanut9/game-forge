---
id: engine-phaser
name: Engine · Phaser + TS core
description: 'Engine know-how for games whose game.config.json says engine phaser — ts-core adapter, Phaser 4 rendering, Vite dev server, dev panel'
requires:
  connectors: []
  rules: [deterministic-core, numbers-in-data]
summary: 'load when game.config.json says `"engine": "phaser"` — rules in a ts-core GameDefinition, Phaser only renders, Vite + dev panel, `window.__GAME__` for browser checks.'
---

## When to use
Any code task in a game whose `game.config.json` has `"engine": "phaser"`
(adapter `ts-core`). Load it after `GAME.md` and before the ticket.

## Steps
1. **Know the split.**
   - `src/core/` exports a `GameDefinition` as the default export of
     `src/core/index.ts` (`entry` in `game.config.json`): `id`, `fixedDt`,
     `init({seed, level, data})`, `step(state, input, ctx)` (mutates state in
     place), and optional `entities`, `commands`, `bot`, `metrics`, `done`,
     `ui`. Pure TypeScript, no Phaser import.
   - `src/render/` is Phaser 4. Scenes read the live state and draw it. They
     never change game state.
   - `src/ui/` builds menus and HUD from the `ui()` nodes.
   - `data/` holds every tunable number; `ctx.data.<file>` reads it.
2. **Randomness and time.** Only `ctx.rng` and `ctx.frame`. Do not use Phaser
   physics, timers or tweens to decide gameplay; Phaser physics is only
   deterministic when inputs are. Collisions that matter live in `src/core/`.
3. **Run it.**
   - Headless: `game hello`, `game reset --seed 7`, `game step 600 --seed 7`,
     `game query`, `game test`, `game verify`. These never start Phaser.
   - Browser: `bun run dev` (Vite, port from `web.port`, default 5173). The
     page exposes `window.__GAME__` (same API plus `screenshot()`), which
     `game shot` and the smoke test use. Needs Playwright installed.
   - Build: `bun run build`.
4. **Dev panel.** The kit's dev panel (Vite plugin) shows sliders bound to
   `data/`, live variant switching, and the F8 feedback key. Add a slider when
   the human is likely to tune a number.
5. **Add a command** for tests (`spawn`, `give`, `setVar`) in the
   definition's `commands`, so scenarios can `call:` it.

## Done when
- The change keeps `src/core/` free of Phaser imports, randomness and clocks,
  and `game verify` is measured green by awo.
