# AGENTS.md — GF workspace

> Canonical instructions for every AI agent working in this workspace.
> `CLAUDE.md` and `GEMINI.md` import this file — edit here, not there.

## Project
- **Key:** `GF`
- **Type:** AWO orchestration workspace (multi-repo)

## Game Forge conventions
Game Forge is a workspace for making games with AI agents. The agent controls
each game through one command contract (`game …`), proves every change with
fast headless tests, and leaves feel, fun and taste to the human.

**Two stages.** Stage 1 · Design: D1 Pitch → D2 Toy → D3 Feel → D4 Look →
D5 Cast → D6 Greybox → vertical slice (`instructions/design-stage.md`).
Stage 2 · Build: ticket → teach-back → failing test → build → checks →
playtest → ship (`instructions/build-loop.md`). Each gate and ticket is an awo
requirement; the human's `awo req approve` is the go signal.

**Where games live.** `forge new-game <slug>` makes each game its own git repo
at `games/<slug>/` and links it as `repos/<slug>` with `awo connect`. Agents
work through `repos/<slug>` (task worktrees under `repos/.worktrees/`). Before a
game task, read `repos/<game>/GAME.md`, its `AGENTS.md`, and the engine skill
named in its `game.config.json`.

### This workspace is a git repo (on purpose)
This overrides the awo note "Never turn the workspace root into a git
repository" below, for this workspace only. The hub is the GitHub template, so
rules, roles, skills, formats, `kit/` and requirement/goal history are
versioned. Games live in `games/<slug>` as separate repos and are linked into
`repos/`; both folders are gitignored, so no repo is nested in the hub's
history. Open the generated `GF.code-workspace` in VS Code so Source Control
sees every game repo. Never `git add` anything under `games/` or `repos/` from
the hub.

### Non-negotiables
- **Deterministic core**: no `Math.random`, `Date.now` or timers in
  `src/core/`; use `ctx.rng`, `ctx.frame` (`deterministic-core`).
- **Numbers in `data/`**, never literals in code (`numbers-in-data`).
- **Formats are schemas**: start every design file from `forge/templates/`;
  `forge/schemas/` + `forge spec-check` enforce it (`formats-are-schemas`).
- **Teach-back before `src/` edits**, approved by the human; a hook blocks
  edits without it (`teach-back-before-build`).
- **The human approves** baselines, locked references, gates and taste
  (`baselines-need-human`, `ask-human-about-taste`); playtest = goal verdict.
- **Review desk**: visual and audio decisions happen on the game's desk
  artifact (`reviewDesk` in `game.config.json`) via `post-review`, never in chat.
- **Done** = `bun x game verify` measured by awo:
  `awo task event <T> test --repo <game> --run "bun x game verify" --baseline`.

### Command card (Game Forge)
```
forge new-game <slug> --engine phaser      new game repo, linked + test command declared
forge spec-check <file> | --changed | --all  validate design files against forge/schemas
forge model-review | anim-review <asset>   render-back + measured checks → review/checks.json
forge audio-check <files>                  loudness, peak, length, loop seams, spectrogram
forge review prepare | apply <asset>       build review/post.json · apply desk feedback.json
forge asset add | import | check           assets/manifest.json provenance
forge lineup · forge disclosure            cast at true scale · store AI disclosure draft
forge pack sync [--dry-run]                upgrade the Game Forge pack in this workspace
game hello | reset | step | query          drive the game headless (--seed, --level, --frames)
game test [--fast] · game verify [--quick] scenarios · full check ladder
game sweep [--seeds N] · game replay <trace> · game shot <scene> · game ui-check
```
Run `game …` inside `repos/<game>`; use `bun x game …` if the kit is not
linked globally.

## Start here in a new session
Run **`awo context`** first. It prints, in ~20 lines: the project and its linked
repos, every goal with its progress, which tasks are blocked or running and why,
requirements still in intake, the last few runs, and **what to do next**.

Do not scan the tree to work this out — that costs tokens and gets it wrong. The
digest is derived fresh from the manifest, `state.json` and the run index every
time, so it cannot be stale. For the full history use `awo log list`; for one run
use `awo log show <runId>`.

## Command card
The commands a session needs most, with the flags that exist — check here before
reaching for `--help`:

```
awo context                                                      where things stand, and what to do next
awo task new --goal <G> --name "…" --targets <repo> --objective "…" --done-when "…"
awo task run <T>                                                 open a run: worktree, brief, who should do it
awo task event <T> test --repo <repo> --run "<cmd>" --baseline   measure — the only test evidence
awo task event <T> note --message "…"                            progress, a decision, or a blocker
awo task complete <T> --summary "…"                              close the run (success by default); commits are captured for you
awo task resume <T>                                              pick up an open run someone else started
awo task evidence <T> --criterion <n> --kind test               tie the latest measured pass to a criterion
awo task recheck <T>                                             re-measure a task that is already closed
awo goal show <G>                                                status, coverage, tasks, PRs and worktrees
awo goal close <G> --dry-run                                     what still stands between the goal and done
awo log tail --task <T>                                          a task's latest run, open runs included
awo log add "…"                                                  record work that is not a task run
```

Human gates (`awo req approve`, `awo goal verdict`) belong to a person. If a human
tells you to record one for them, say so: `--delegated-by "<name>" --instruction
"<their words>"`. Never record a decision nobody made.

## How work is organized
Work flows down a hierarchy: **Requirement → Goal → Tasks**. Each level is a
markdown file with YAML frontmatter. IDs are project-key prefixed:
`GF-R#` (requirement), `GF-G#` (goal), `GF-T#` (task) —
and an ID is permanent, which is why paths are named for IDs and never for titles:

```
requirements/GF-R1.md          intake, not yet planned
requirements/archive/GF-R2.md  suspended, cancelled or rejected
goals/GF-G1/goal.md            the objective and its definition of done
                    /requirement.md         the ask it came from
                    /tasks/GF-T1.md   executable units
goals/archive/GF-G2/           done or cancelled — the whole folder moves
logs/<date>/runs.jsonl                      every event + one row per run
logs/<date>/runs.md                         every run's record, one section each
logs/<date>/workers/                        raw worker output, when dispatched
```

**See `instructions/full-workflow.md` for the canonical end-to-end sequence**
— intake → plan → build & ship (per task) → QA gate → done → archive.

A goal that reaches `done` or `cancelled` is filed away with
`awo goal archive <goal>`: the whole folder moves under `goals/archive/`, tasks,
`state.json` and all, so `awo context` and `awo goal list` show only live work.
Nothing is lost — history still resolves by id, and `awo goal restore <goal>`
brings it back. `awo context` names the finished goals waiting to be filed.

If a goal is too foggy to break into tasks at all — every draft task starts
"depending on whether…" — plan its **decisions** first with `chart-the-unknown`,
not its tasks.

## PR control loop
Before working a pull request, run `awo pr preflight --repo <repo>`. Link it to
the implementation task with `awo pr link <task> --repo <repo> --number <n>`.
Use `awo pr reconcile <task>` after every review/check cycle; it snapshots the
live PR and creates focused repair tasks for unresolved review threads. Record
acceptance-criterion evidence with `awo task evidence` and inspect coverage with
`awo goal trace`. Finish only through `awo pr finalize <task>`: it never approves
a PR and applies the configured merge policy.

## Adding your own
Drop a file in the directory and awo picks it up — the lists below are generated
from `rules/`, `skills/` and `agents/`, so there is nothing to register:

- **a rule** (always-on policy) → `rules/<id>.md`, or `awo rule new <id>`
- **a skill** (an invokable procedure) → `skills/<id>.md`
- **a role** → `agents/<id>.md`, or `awo agent add <name>` from the catalog
- **workflow glue** → `instructions/<name>.md`
- **project conventions** → anywhere in this file OUTSIDE the generated markers.
  `awo upgrade` merges template changes around your edits; it only asks when the
  same lines changed on both sides.

Each file needs `id:` and `summary:` in its frontmatter — `summary` is the line that
appears in the generated list.

## Scaffolding primitives
- **rules/** — always-on policy you MUST follow (not invoked; ambient).
- **skills/** — invokable procedures ("how to …").
- **agents/** — roles that use skills, obey rules, and are granted connectors.
- **instructions/** — workflow glue that sequences the above for a situation.
- **connectors** — external systems (declared in `.workspace/connectors.json`).

## Always-on rules (apply to all work)
<!-- awo:generated rules -->
- `acceptance-criteria-required` — a goal needs QA sign-off, not just passing tasks, before `done`.
- `ask-human-about-taste` — fun, feel, look, art direction, scope and anything that contradicts GAME.md are the human's call — ask with 2–3 options and a recommendation; decide file layout, tests, refactors and in-range balance yourself.
- `assets-have-provenance` — every file in a game's `assets/` has an entry in `assets/manifest.json` (source, tool, model, prompt, seed, refs, licence, approval, disclosure); add it with `forge asset add|import`, check it with `forge asset check`.
- `baselines-need-human` — never create or update files in a game's `baselines/`, a locked `ref/` image, or an `approved` status on your own; only a human decision on the review desk or a human-run gate does that.
- `conventional-commits` — commit messages follow Conventional Commits.
- `design-before-content` — build only from approved design files — no characters, maps or art before the D2 toy gate is approved, and no production ticket without a link to an approved design file; fix a wrong design in the design stage, not with more tickets.
- `deterministic-core` — no Math.random, Date.now, setTimeout or rendering in a game's `src/core/` — use `ctx.rng` and `ctx.frame`; same seed + same inputs must give the same state.
- `evidence-not-claims` — never write "the suite passes"; have awo run it with `awo task event <id> test --run "<cmd>" --baseline`. Only a measured pass closes a task.
- `formats-are-schemas` — every design file starts from its blank copy in `forge/templates/`, carries a `format: <name>/v<n>` line, and must pass `forge spec-check`; never invent a new layout for a known file type.
- `human-approval-required` — AI never approves a PR; merge authority follows `pullRequests.mergePolicy` and GitHub's required checks/reviews.
- `isolate-task-worktrees` — concurrent tasks on the same repo never share a working tree.
- `no-push-to-main` — never commit/push directly to `main`; use a PR.
- `numbers-in-data` — speeds, costs, timings, HP and every other tunable number go in the game's `data/` files (read via `ctx.data`), never as literals in `src/`; balance passes touch only `data/`.
- `pick-reasoning-effort` — match thinking budget to the work; `medium` is the default.
- `pr-requirements` — every PR needs description, testing section, linked task.
- `record-every-run` — every piece of work leaves a log entry; non-task work uses `awo log add`.
- `stay-in-scope` — only touch repos declared as a task's `targets`.
- `teach-back-before-build` — before editing a game's `src/`, write the teach-back (two examples, one non-example, assumptions) into the awo requirement; the human's `awo req approve` is the go signal, and a hook blocks `src/` edits without it.
- `tests-must-pass` — a task/PR can't proceed with failing or unverified tests.
- `use-declared-skills` — if a skill covers the step you are about to take, open it first and name it in the run — deciding it "looks straightforward" is how skills go unused.
<!-- /awo:generated -->

## Choosing a role — you usually don't need to be told
Every artifact already says who owns the work. Adopt the role yourself, in this
order of precedence:

1. **A task's `agent:` frontmatter wins.** Working `GF-T#` with
   `agent: data-engineer` means you are `data-engineer` for that task, whatever
   the instruction's default owner says.
2. **Otherwise, the instruction's `owner:` frontmatter.** Following
   `plan-a-goal` means you are `tech-lead`.
3. **Otherwise, infer from the ID type**: `GF-R#` → `product-manager`,
   `GF-G#` → `tech-lead`, `GF-T#` → `software-engineer`.
4. **Only if none of those apply, ask** which role is intended — don't silently
   act as a generalist, because that is how rules get skipped.

Read that role's file in `agents/` before acting, and stay inside its
boundaries. A human naming a role explicitly always overrides the above.

## Available skills
<!-- awo:generated skills -->
- `add-feature` — ticket → teach-back → failing scenario → build (core/data/render) → hook fast check → `game verify` measured by awo → your playtest → ship.
- `animation-sheet` — anim.yaml → frames from the approved model → `forge anim-review` (timing, foot slide, loop seam, hit frame) → post strip + playback to the desk.
- `asset-import` — approved file → `forge asset import` (ai) or `forge asset add` (hand/library) → `forge asset check`; candidates stay in .forge-cache/.
- `audio-pass` — sfx/music cards → 2–3 options → `forge audio-check` (loudness, peak, length, loop seam) → A/B on the desk. The agent can't hear; your ears decide.
- `balance-pass` — `game sweep` → change data/ only → `game sweep` again → before/after table for you.
- `chart-the-unknown` — use when a goal is too big or too foggy to break into tasks — plan the DECISIONS first, one per session, before any task that touches a repo.
- `create-commit` — stage + commit with a conventional message.
- `create-task-worktree` — give a task its own isolated git worktree + branch.
- `design-interview` — D1 — ask multiple-choice questions (recommended first, max 5 a round), write design/00-pitch.md + open-questions.md, play the game back in three sentences.
- `engine-godot` — EXPERIMENTAL — the Godot adapter is not built in v1; `game` commands will not work on a Godot game. Use Phaser, or plan the adapter as its own goal.
- `engine-phaser` — load when game.config.json says `"engine": "phaser"` — rules in a ts-core GameDefinition, Phaser only renders, Vite + dev panel, `window.__GAME__` for browser checks.
- `file-bug` — promote a human-confirmed new-scope gap to a requirement.
- `fix-bug` — trace → `game replay` fails → snapshot/restore to the bad frame → smallest fix → replay passes and stays as a regression test.
- `greybox-map` — D6 — text tile maps + beat charts in design/maps/, checked for reachability, softlocks and pacing before any art.
- `model-sheet` — card numbers → reference candidates → your pick → read-back → blockout → build → `forge model-review` → post to the desk.
- `new-game` — `forge new-game <slug> --engine phaser` (repo in games/, linked as repos/<slug>) → publish the review desk → write its URL to game.config.json → open D1.
- `open-pr` — branch, push, open a PR from the template.
- `post-review` — `forge review prepare` → upload images with the Artifact tool → `ArtifactData set` reviews/<asset>-v<n> → later `ArtifactData get` → feedback.json → `forge review apply`.
- `refine-requirement` — turn a raw ask into a clear, scoped requirement.
- `release-build` — `game verify` green → playtest.yml builds and uploads to itch.io with butler (BUTLER_API_KEY secret) → F8 feedback → traces/; `forge disclosure` for stores.
- `resolve-pr` — address review feedback, then follow configured merge authority.
- `run-tests` — have awo measure each target's declared test command — never run it yourself and report.
- `sync-repos` — reconcile `repos/` with the manifest before starting work.
- `teach-back` — write "what I will build" (two examples, one non-example, [ASSUMPTION]s) into the awo requirement, propose it, wait for `awo req approve`.
- `ui-screen` — design/ui spec → screen in src/ui → `game ui-check` (overflow, contrast, touch size, pseudo-localization) → `game shot` → post to the desk.
- `variants` — D3/D4 — build 2–3 options (dev panel variants for feel, mockups for look), let the human pick, record the pick as numbers or an approved image.
- `verify-acceptance-criteria` — check a goal's definition-of-done as a whole.
<!-- /awo:generated -->

## External agent skills
These are **not** awo skills. awo's skills above are flat markdown you read; these
are open-ecosystem skills installed under `.claude/skills/` and surfaced by the
harness itself, so you invoke them the way you invoke any skill. They are declared
in `.workspace/agent-skills.json` and installed by `awo skill sync`.

Reach for them under the same rule as everything else (`use-declared-skills`): if
one covers the step you are about to take, use it. The two that get skipped most
are the two that feel like thinking rather than procedure — **`research`** before
answering from memory or a single file, and **`diagnosing-bugs`** before proposing
a fix for anything broken, throwing, failing or slow.

<!-- awo:generated agent-skills -->
- `find-skills` — use when a task needs a capability this workspace has no skill for — search the ecosystem before hand-rolling the procedure. _(user-global only — not in this workspace)_
- `agent-browser` — use for anything that must be seen in a real browser — visual bugs, UAT journeys, form flows; it is the driver, judging from source is what it replaces. _(not installed — `awo skill sync agent-browser`)_
- `research` — use before answering any question you would otherwise answer from memory or one file — it forces primary sources and leaves a cited markdown file behind. _(not installed — `awo skill sync research`)_
- `diagnosing-bugs` — use the moment something is broken, throwing, failing or slow — build a loop that goes red on the bug first, before proposing any fix. _(not installed — `awo skill sync diagnosing-bugs`)_
- `seo` — use when asked to improve search visibility, meta tags, sitemaps or structured data — it audits against Lighthouse rather than guessing at ranking factors. _(not installed — `awo skill sync seo`)_
- `vercel-react-best-practices` — use when writing or reviewing React/Next.js — 70 rules ranked by impact, with waterfalls and bundle size first. _(not installed — `awo skill sync vercel-react-best-practices`)_
- `frontend-design` — use when building a new UI surface and the look matters — it forces an aesthetic direction up front instead of the default templated result. _(user-global only — not in this workspace)_
- `playwright-best-practices` — use before writing or debugging a Playwright spec — selectors, fixtures and parallelism are where these tests go flaky. _(not installed — `awo skill sync playwright-best-practices`)_
<!-- /awo:generated -->

`awo skill external` shows what is declared and whether it is really installed;
`awo skill sync [name]` installs it. A line marked _user-global only_ works on this
machine and will not survive a clone or a scheduled run.

## Agents
<!-- awo:generated agents -->
- `art-director-assistant` — runs the model sheet and animation loops — prompts from the style bible, measured checks, review desk posts; never judges beauty.
- `asset-wrangler` — imports approved assets with provenance, keeps manifest.json and LFS clean, drafts the AI disclosure.
- `audio-wrangler` — makes sfx/music options from audio cards, runs forge audio-check, posts A/B options; the human's ears decide.
- `code-reviewer` — reviews PRs and reports readiness; it never approves.
- `game-designer` — runs the design stage (D1–D6) — interviews you and writes design/ files only, never code.
- `gameplay-engineer` — builds gameplay from an approved ticket — scenario first, rules in src/core, numbers in data/.
- `playtest-reviewer` — read-only — reviews verify reports and screenshots and writes notes; never edits, never grades its own work.
- `product-manager` — owns intake: raw ask → refined requirement → goal.
- `qa-engineer` — verifies a goal as a whole; routes in-scope gaps to repair and new scope to intake.
- `release-engineer` — takes a verified task through its configured PR outcome.
- `software-engineer` — writes the code for a task and verifies it via tests.
- `tech-lead` — decomposes a goal into runnable tasks.
- `test-engineer` — writes scenarios and replays that fail first, runs sweeps, keeps the check ladder green.
- `ui-engineer` — builds menus and HUD from design/ui specs; runs ui-check and posts screens for review.
<!-- /awo:generated -->

> This is the **default baseline** installed at init — domain-agnostic, just
> enough for the link → plan → work → ship loop to function. Anything
> project-specific (a deploy skill, a specialized agent, a new rule) is added
> later: a rule with `awo rule new <id>`, a skill or role by dropping its file
> into `skills/` or `agents/`, or one from the library's catalog with
> `awo skill add <name>` / `awo agent add <name>`.

## Configuration is workspace-local — never in `$HOME`
Every command (`awo skill add`, `awo agent add`, `awo goal new`, `awo task run`,
…) reads and writes **only inside this workspace directory**. Nothing lands in
`~/.config/awo/`, `~/.awo/`, or any machine-global path. If an agent runtime
(Claude Code, Gemini CLI, etc.) invokes `awo`, all resulting state changes
appear here — copy this workspace to another machine and it behaves
identically.

The one exception is connector credentials (MCP tokens, API keys), which
can't be tracked in git. They live in `.workspace/credentials/` (gitignored)
— still workspace-local in **location**, just per-machine in **provisioning**.

## Working repos
Linked repos live in `repos/` (gitignored). The **manifest is the source of
truth** — `repos/` is reconstructed from it via `awo sync`. Do not assume
`repos/` contents travel with this workspace.

**Never turn the workspace root into a git repository** (`git init` here). Code
history lives in the linked repos and their task worktrees; a repo at the root
nests every one of them inside it, and editors stop discovering the linked repos
in folder mode.

## Connectors
Declared in `.workspace/connectors.json`. Agents receive least-privilege access.
Credentials are per-machine and never committed.
