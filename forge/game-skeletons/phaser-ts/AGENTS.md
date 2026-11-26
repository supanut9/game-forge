# AGENTS.md — __GAME_NAME__

Only what differs from the workspace rules. Read the workspace `AGENTS.md` (two folders up, `../../AGENTS.md`)
first; its rules (deterministic core, numbers in data/, teach-back before `src/` edits, humans approve
baselines and taste) all apply here. Then read `GAME.md` and the `engine-phaser` skill.

## Engine
- Engine: **Phaser 4** (renderer only) · adapter: **ts-core** · bundler: **Vite** · runtime: **bun**.
- Rules: `src/core/index.ts` default-exports the `GameDefinition`. Pure TypeScript — no Phaser import,
  no `Math.random` / `Date.now` / timers. Randomness = `ctx.rng`, time = `ctx.frame` × `fixedDt`.
- View: `src/render/` draws `game.state`; `src/ui/hud.ts` draws the core's `ui()` nodes. Neither changes state.
- Numbers: `data/*.json` (loaded by basename into `ctx.data`). `data/feel.json` mirrors
  `design/02-feel.yaml`; its `"spec"` field names the design file. Feel variants: `data/variants/*.json`.

## Commands
```
bun install                 first time
bun run dev                 dev server on :5173 with the dev panel
bun run build               static build in dist/ (what playtest.yml uploads)
bun test                    unit tests on the core (test/)
bun x game test --fast      scenarios in scenarios/*.yaml
bun x game verify --quick   unit + scenarios + sweep (the hooks run this)
bun x game verify           full ladder incl. browser smoke + screenshots (needs `bunx playwright install chromium`)
bun x game sweep            200 seeded bot runs on level_1 → metrics
bun x game replay traces/feedback-<n>.json
```

## In the browser
- `` ` `` toggles the dev panel: sliders for every number in data/, the variant switcher, **Save to data/**.
- **F8** saves a playtest bug: the input trace, a screenshot and a note → `traces/feedback-<n>.json`
  (dev server) or a downloaded JSON file (static build). Replay it with `game replay`.
- `window.__GAME__` is the same API as the headless game (hello, step, query, snapshot, screenshot …).
  Add `?manual` to the URL to stop the render loop from stepping, so only agent calls advance the game.
  `?seed=7&level=test_flat` picks the seed and level.

## Special constraints
- `test_flat` is defined in code for scenarios; edit level layouts in `data/level_1.json` (read at reset,
  so press **Restart level** in the panel after moving platforms).
- `vite --configLoader runner` in the scripts is required: the kit ships TypeScript, which Node will not
  load from `node_modules` on its own.
- Large binaries (art, audio, fonts, baselines) go through Git LFS (`.gitattributes`); every file in
  `assets/` needs an entry in `assets/manifest.json` (`forge asset add|import`).
