# Changelog

All notable changes to the Game Forge template are recorded here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-11-26

### Added
- awo workspace hub (project key `GF`) with the Game Forge conventions in
  `AGENTS.md`.
- Game rules: deterministic core, numbers in data, formats are schemas,
  teach-back before build, baselines need a human, assets have provenance, ask
  the human about taste, design before content.
- Game roles: game designer, gameplay engineer, test engineer, UI engineer,
  art director's assistant, audio wrangler, asset wrangler, playtest reviewer.
- Skills for the design stage (design-interview, variants, greybox-map,
  model-sheet, animation-sheet, audio-pass, ui-screen, post-review,
  teach-back) and the build stage (add-feature, fix-bug, balance-pass,
  asset-import, new-game, release-build, engine-phaser, engine-godot
  (experimental)).
- Workflows: design stage, build loop, model sheet loop, audio loop, release,
  new game.
- File formats (`forge/schemas`, `forge/templates`) and Claude Code hooks
  (`forge/hooks`).
- Phaser + TypeScript game skeleton.
- `@supanut9/game-forge-kit`: `forge` and `game` CLIs, deterministic core and
  ts-core adapter, scenario runner, seed sweep, replay, model/animation/audio/UI
  checks, review desk, asset manifest and disclosure draft.
