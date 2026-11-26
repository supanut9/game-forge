#!/usr/bin/env bun
import { dispatch } from "./dispatch.ts";

const commands: Record<string, string> = {
  hello: "engine, game id and capabilities",
  reset: "reset with --seed/--level and print the initial state",
  step: "step N frames from a fresh reset (--seed, --level, --input JSON) and print the result",
  query: "query entities with a JSON selector after --frames",
  test: "run scenarios (--fast: scenarios only)",
  verify: "full check ladder: unit, scenarios, sweep, smoke, visual (--quick skips slow rungs)",
  sweep: "run many seeded bot games and report metrics (--seeds N)",
  replay: "replay a trace/v1 file and print events/state",
  shot: "screenshot the running dev build (needs playwright)",
  "ui-check": "overflow, contrast and pseudo-localization checks on the game's UI nodes",
};

process.exit(await dispatch("game", commands, process.argv.slice(2)));
