# Game Forge

A GitHub template for making games with AI coding agents.

The agent does not play your game by looking at it. It controls the game
through one command contract, proves every change with fast headless tests,
and only hands you what needs a human: feel, fun and taste.

Game Forge is three things in one repo:

- an **[awo](https://www.npmjs.com/package/@supanut9/awo) workspace** — requirements,
  goals, tasks, human gates and a run log, so "tests passed" is measured, not
  claimed;
- the **Game Forge pack** — rules, roles, skills, workflows, file formats and
  hooks for game work;
- the **kit** (`kit/`, published as `@supanut9/game-forge-kit`) — the `forge`
  and `game` command-line tools, a deterministic game core, a test runner,
  asset checks and a review desk.

Each game you make is its own git repo, created inside your workspace.

## Requirements
- [Bun](https://bun.sh) 1.2 or newer
- [awo](https://www.npmjs.com/package/@supanut9/awo) 0.8.0 or newer
- git and [Git LFS](https://git-lfs.com)
- An AI coding agent that reads `AGENTS.md` (Claude Code is wired up with hooks
  in `.claude/settings.json`)
- Optional: [Playwright](https://playwright.dev) for browser smoke tests and
  screenshots; [Blender](https://www.blender.org) for 3D render-back checks

## Quick start
1. On GitHub, press **Use this template** and create your workspace repo.
   Clone it.
2. Install the kit and make its commands available:
   ```sh
   cd kit
   bun install
   bun link          # registers the local kit; or install it from npm instead
   cd ..
   ```
   If `forge` and `game` are not on your PATH afterwards, run them as
   `bun kit/src/cli/forge.ts …` from the workspace root, or install
   `@supanut9/game-forge-kit` from npm.
3. Check the workspace:
   ```sh
   awo context
   ```
4. Start your first game:
   ```sh
   forge new-game ember-run --engine phaser
   ```
   This creates `games/ember-run/` as its own git repo (with Git LFS), links it
   into the workspace as `repos/ember-run`, and tells awo how to test it.
5. Ask your agent to continue with the `new-game` skill. It sets up the game's
   review desk and opens the first design step (D1) for you to answer.

## How it works

### Two stages
**Stage 1 · Design.** Find out what the game is before building content. Six
small steps, each ending at a gate you approve:

| step | you decide | the agent makes |
|---|---|---|
| D1 Pitch | fantasy, 2–3 reference games, platform | `design/00-pitch.md`, open questions |
| D2 Toy | pillars, verbs, 30-second loop | a grey, playable toy |
| D3 Feel | which variant feels right | `design/02-feel.yaml`, three live variants |
| D4 Look | palette, mood, target screenshot | three mockups, the style bible |
| D5 Cast | who is in the game, and why | one spec card per character, enemy, item |
| D6 Greybox | what each level is for | text tile maps checked for reachability |

Then a **vertical slice**: one level at final quality. You decide go, change
or stop.

**Stage 2 · Build.** One ticket at a time, eight steps: ticket → teach-back →
failing test → build → fast check → `game verify` → your playtest → ship.

### What the agent will always do
- Keep game rules deterministic (seeded random, fixed timestep), so tests can
  be trusted.
- Put tunable numbers in `data/`, not in code.
- Restate a ticket ("teach-back") and wait for your OK before changing code.
- Write a failing test before a feature, and a failing replay before a bug fix.
- Post art, animation, audio and UI to the review desk and wait for your
  decision.
- Record where every asset came from and under what licence.

### What it will always ask you
Is it fun, does it feel right, does it look right, what is in scope, and
whether a new screenshot baseline is correct.

## Folder overview
```
AGENTS.md            rules every agent reads first (CLAUDE.md, GEMINI.md point here)
rules/               always-on policies, each saying how it is checked
agents/              roles: game-designer, gameplay-engineer, test-engineer, …
skills/              step-by-step playbooks: design-interview, model-sheet, add-feature, …
instructions/        long-form workflows: design-stage, build-loop, release, …
forge/schemas/       exact fields for every file format
forge/templates/     a blank copy of every file format
forge/hooks/         after-edit, check-formats, before-done
forge/game-skeletons/ starter games (phaser-ts)
kit/                 the forge and game tools, and the review desk page
requirements/ goals/ awo: design gates, tickets and tasks
games/               your game repos (ignored by this repo)
repos/               links to your game repos, managed by awo (ignored)
```

## Commands
```
forge new-game <slug> --engine phaser   create a game
forge spec-check --changed              check design files against their formats
forge review prepare | apply <asset>    send work to the review desk, read your decision
forge asset import | check              asset provenance
game test --fast                        scenarios, in seconds
game verify                             the full check ladder
game replay <trace>                     replay a recorded bug
```
Run `forge help` and `game help` for the full list.

## Engines
Phaser 4 with a TypeScript core is the supported engine. Godot is planned but
not built yet.

## Upgrading
`awo upgrade` updates the awo parts; `forge pack sync` updates the Game Forge
pack. Both merge around your own edits. Game repos update the kit through npm
versions.

## Licence
MIT — see [LICENSE](LICENSE). Each game repo chooses its own licence.
