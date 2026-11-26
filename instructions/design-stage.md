---
id: design-stage
name: Design stage — D1 to vertical slice
description: Stage 1 of every game — six small gates (pitch, toy, feel, look, cast, greybox) and a vertical slice, each an awo requirement the human approves
owner: game-designer
appliesTo: [GF-R]
summary: Design stage — D1 Pitch → D2 Toy → D3 Feel → D4 Look → D5 Cast → D6 Greybox → vertical slice; each gate is an awo requirement, `awo req approve` passes it.
---

Run once per game, and again for each big new area (a new mode, a new biome).
Do the gates in order. A gate can be quick for a small game, but none is
skipped (rule: `design-before-content`). Every output stays in
`repos/<game>/design/` and is what later tickets link to.

## How a gate maps to awo
- **One requirement per gate**:
  `awo req new --title "<Game> · D2 Core loop and toy"`.
- **The gate checklist is its acceptance criteria.** Copy the checklist below
  into `## Draft acceptance criteria`.
- The agent does the gate's work while the requirement is in intake, then runs
  `awo req propose <R>`.
- **The human's `awo req approve <R>` is the gate.** `awo req reject <R> --why
  "…"` sends it back with the reason. Nobody else approves (rule:
  `baselines-need-human`).
- **Gates that need code** (D2 toy, D3 variants wiring, the vertical slice)
  open a separate build ticket inside the gate: a requirement with a
  teach-back (`teach-back`), approved by the human, then
  `awo goal new --from <build R>` → tasks → `add-feature`. Link the build
  requirement from the gate requirement. The `check-formats` hook blocks `src/`
  edits until that build ticket is approved.
- Every design gate also needs: all touched design files pass
  `forge spec-check`, and `design/open-questions.md` has no open items for
  this gate.

## The gates

### D1 · Pitch and references — skill `design-interview`
The human decides the player fantasy, 2–3 reference games, platform and
session length. Checklist:
- [ ] `design/00-pitch.md` has the fantasy, 2–3 references with what to take
      from each, platform, input and session length.
- [ ] `design/open-questions.md` lists every unknown; every guess is tagged
      `[ASSUMPTION]`.
- [ ] The three-sentence playback is in the requirement.
- [ ] The human read the playback and said "yes, that's the game".

### D2 · Core loop and toy — skills `design-interview`, `add-feature`
The human decides three pillars, the main verbs and the 30-second loop.
Checklist:
- [ ] `design/01-loop.md` has three pillars, the verbs, and the 30-second loop.
- [ ] A grey toy exists: one room, only the main verbs, no art.
- [ ] awo holds a measured pass of `bun x game verify` for the toy's task.
- [ ] The human played the toy for five minutes.
- [ ] The main action is fun with grey boxes. If not, change the action, not
      the content. No characters, maps or art start before this passes.

### D3 · Feel targets — skill `variants`
The human picks the variant that feels right. Checklist:
- [ ] `design/02-feel.yaml` turns every feel adjective into numbers.
- [ ] Three variants are switchable live in the dev panel, with sliders.
- [ ] The human picked one; the final numbers are in `02-feel.yaml` and
      `data/`.
- [ ] Scenarios assert those numbers, and `game test` is green.

### D4 · Look target — skills `variants`, `post-review`
The human decides mood references, the palette and one target screenshot.
Checklist:
- [ ] The same screen mocked up in three styles, posted side by side on the
      desk.
- [ ] The human's pick is applied with `forge review apply`.
- [ ] `design/style/` has `style-bible.md`, `palette.json`,
      `generation.yaml`, `ui-rules.md`, `anchors/` and `target-shot.png`.
- [ ] The chosen mockup is the reference image for every visual check.

### D5 · Characters, enemies, items — skills `model-sheet`, `post-review`
The human decides the cast and what each one is for. Checklist:
- [ ] One spec card per thing in `design/characters|enemies|items/<name>/card.yaml`:
      role, fantasy, verbs, stats, silhouette, animations, counterplay, `is_not`.
- [ ] Every card links to a pillar; anything serving no pillar is flagged.
- [ ] Every card passes `forge spec-check`.
- [ ] `forge lineup` shows the whole cast at true scale on one sheet.
- [ ] Every visible thing has a model sheet started (`model-sheet`).
- [ ] The human approved the cards; only approved cards get built.

### D6 · Greybox maps — skill `greybox-map`
The human decides what each level is for and its beats (teach, test, twist,
reward). Checklist:
- [ ] `design/maps/<level>.txt` and `<level>.yaml` per level, passing
      `forge spec-check`.
- [ ] Every required route has a passing scenario using the D3 numbers.
- [ ] The sweep reports no softlocks; the pacing report is in the requirement.
- [ ] The human played the grey version and approved the layout before any
      art.

### Vertical slice
One level at final quality, with all core systems, art and sound in place.
Built with the normal feature workflow (`instructions/build-loop.md`), with
tickets linking the D1–D6 files. Checklist:
- [ ] Every slice ticket is closed with a measured `bun x game verify` pass.
- [ ] Every visible and audible asset is approved on the desk and has a
      manifest entry (`forge asset check` passes).
- [ ] The human played the slice.
- [ ] Decision: **go** (`awo req approve`), **change** (`awo req reject --why
      "…"`, list the changes), or **stop** (`awo req cancel --why "…"`).

After a go, production is mostly more content against designs already
approved. If a playtest later shows the design itself is wrong, come back to
the gate for that part. Do not patch a design problem with more tickets.
