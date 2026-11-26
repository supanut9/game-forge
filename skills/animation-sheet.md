---
id: animation-sheet
name: Animation sheet
description: Build animations from anim.yaml, render strips and onion skins, run timing and foot-slide checks, post to the review desk
requires:
  connectors: []
  rules: [ask-human-about-taste, baselines-need-human, formats-are-schemas, assets-have-provenance]
summary: anim.yaml → frames from the approved model → `forge anim-review` (timing, foot slide, loop seam, hit frame) → post strip + playback to the desk.
---

## When to use
After a character's model is approved, for each animation in its card's
`animations:` list.

## Steps
1. Write `repos/<game>/design/<kind>/<name>/anim.yaml` from the anim template:
   for each animation, frames, fps, key poses, loop or one-shot, hit frame,
   sound cue, and an "is not" line. `forge spec-check` it.
2. Make the frames from the approved model (sprite tool or Blender). Keep
   candidates in `.forge-cache/`.
3. Run `forge anim-review repos/<game>/design/<kind>/<name>`. It renders the
   frame strip, an onion-skin overlay and a playback clip, and checks frame
   count and timing, steady silhouette size, feet not sliding, palette per
   frame, the loop seam, and that the hit frame matches the gameplay event.
4. Fix every failure and re-run before posting.
5. Post with `post-review` (kind `anim`, images of kind `strip` with `frames`
   and `fps`). The desk plays it at 1x and 0.5x.
6. On approve: `forge review apply`, then `asset-import`.

## Done when
- `forge anim-review` reports no failures.
- The desk decision is `approve`, applied, and the frames have manifest
  entries.
