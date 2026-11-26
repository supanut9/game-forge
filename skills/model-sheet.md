---
id: model-sheet
name: Model sheet
description: The model sheet loop for any visible thing — card numbers, reference candidates, human pick, read-back, blockout, build, render-back checks, review desk
requires:
  connectors: []
  rules: [ask-human-about-taste, baselines-need-human, formats-are-schemas, assets-have-provenance]
summary: card numbers → reference candidates → your pick → read-back → blockout → build → `forge model-review` → post to the desk.
---

## When to use
For every character, enemy or item the player can see (D5 and later), and when
an approved model must change.

## Steps
1. **Card first.** In `repos/<game>/design/<characters|enemies|items>/<name>/card.yaml`
   (from the card template) fill the `visual:` block: `height_px`,
   `head_body_ratio`, `scale_vs_player`, `palette`, `silhouette_min_match`,
   `budget`, `pivot`, `facing`, `views`, `must_read_as`. Run
   `forge spec-check` on it.
2. **Reference candidates.** Generate 3–4 turnaround sheets (front, 3/4, side,
   back) plus a strip of solid black silhouettes, using the style bible and
   `design/style/generation.yaml`. Keep candidates in `.forge-cache/`. Post them
   on one page with `post-review` (kind from the card).
3. **Pick and mark up.** The human picks one and circles changes on the desk.
   Pull the feedback (`post-review`, part 2). Read both the marked image and
   every note text. The approved image goes in `<name>/ref/` and is locked.
4. **Read-back.** Write `<name>/readback.md` from its template: parts, colours,
   proportions, and `[QUESTION]` lines for anything unsure. Wait for the
   human's corrections and keep them in the file. A model cannot be posted for
   review without a read-back.
5. **Blockout.** Grey shapes at true scale. Run `forge lineup` to place it next
   to the player and the cast; post the lineup if size is in question.
6. **Build** the sprite (with rotations) or the 3D model from the approved
   reference.
7. **Render-back and checks.** `forge model-review repos/<game>/design/<kind>/<name>`
   renders the build in the same views, size and light and writes
   `review/checks.json` (silhouette match, palette, height, budget, pivot).
   Never write `checks.json` by hand. Fix every `fail` and re-run before
   asking the human anything.
8. **Approve.** Post the comparison sheet, in-game shot, checks and read-back
   with `post-review`. On approve, `forge review apply` records it and the
   renders become the baseline. Import the files with `asset-import`.

## Done when
- `review/checks.json` has no `fail`.
- The desk decision is `approve` and `forge review apply` ran.
- The card is `approved` and the files are in `assets/` with manifest entries.
