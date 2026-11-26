---
id: variants
name: Variants
description: D3/D4 — build 2–3 playable or visible options for feel or look, let the human pick, record the pick as numbers or an approved image
requires:
  connectors: []
  rules: [ask-human-about-taste, numbers-in-data, formats-are-schemas]
summary: D3/D4 — build 2–3 options (dev panel variants for feel, mockups for look), let the human pick, record the pick as numbers or an approved image.
---

## When to use
Any decision about feel or look: jump and movement at D3, the look target at
D4, and later any "make it feel more X" note. Never settle feel or look from
text alone.

## Steps
### Feel (D3)
1. Turn each adjective into numbers in `repos/<game>/design/02-feel.yaml`
   (from its template): for example jump height in tiles, time to apex, fall
   gravity multiplier, coyote ms, input buffer ms, run top speed, accel frames.
2. Make three variants (A, B, C) that differ in a way the human will feel.
   Put them in `data/` so the dev panel can switch them live; add sliders for
   the numbers the human is most likely to tune.
3. Start the build (`bun run dev` in the game repo) and tell the human how to
   switch variants and use the sliders.
4. Record the pick and the final slider values in `02-feel.yaml`
   (`# status: approved — picked variant B` is set by the human's approval,
   not by you), and copy the numbers into `data/`.
5. Add or update scenarios that assert the chosen numbers, then `game test`.

### Look (D4)
1. Mock up the same screen (normally the target screenshot) in three styles.
2. Post the three side by side with `post-review` (kind `map` or `ui`).
3. After the human's pick, write `design/style/style-bible.md`,
   `palette.json`, `generation.yaml` and `ui-rules.md` from their templates,
   and keep the chosen mockup as `design/style/target-shot.png`.

## Done when
- Feel: `02-feel.yaml` holds the picked numbers, `data/` matches it, and
  `game test` is green with scenarios that read those numbers.
- Look: the human's pick is recorded through `forge review apply`, and the
  style files pass `forge spec-check`.
