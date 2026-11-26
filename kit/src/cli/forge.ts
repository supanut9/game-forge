#!/usr/bin/env bun
import { dispatch } from "./dispatch.ts";

const commands: Record<string, string> = {
  "new-game": "create a game repo in repos/ from a skeleton (new-game <slug> --engine phaser)",
  "spec-check": "validate design files against forge/schemas (paths | --changed | --all)",
  "model-review": "render-back + silhouette/palette/size checks for a visible asset",
  "anim-review": "frame strip, onion skin, timing/foot-slide/loop checks for an animation",
  "audio-check": "loudness, peak, length, loop-seam checks + spectrogram for audio files",
  "review": "prepare a review post for the desk, or apply desk feedback (review prepare|apply)",
  "asset": "asset manifest: add, import, check (asset add|import|check)",
  "disclosure": "draft the store AI-content disclosure from assets/manifest.json",
  "lineup": "whole cast side by side at true scale (design/lineup.png)",
  "pack": "sync the Game Forge pack into this workspace (pack sync [--dry-run])",
};

process.exit(await dispatch("forge", commands, process.argv.slice(2)));
