---
id: model-sheet-loop
name: Model sheet loop
description: How the human and the agent come to see the same character — approved image, written read-back, measured numbers, render-back — and the same loop for animation and UI
owner: art-director-assistant
appliesTo: [GF-T]
summary: Model sheet loop — card numbers → candidates → your pick + marks → read-back → blockout → build → render-back checks → desk approval → baseline.
---

The agent misjudges exact proportions and small details in images. So every
visible thing gets one shared record with three parts: an approved image, a
written read-back of that image, and measured numbers. Every build is rendered
back into the same views so the two can be compared directly.

## Three gaps, three fixes
| gap | fix |
|---|---|
| You → agent: "a small knight with a big sword" can be drawn a thousand ways | an approved turnaround plus numbers in the card |
| Agent → you: you cannot see what the agent understood | a read-back you correct, plus a grey blockout before detail |
| Build → design: the model drifts from the reference | render-back in the same views, size and light, then measured |

## The loop (skill `model-sheet`)
1. **Card first** (agent) — `visual:` block in `card.yaml`: `height_px`,
   `head_body_ratio`, `scale_vs_player`, `palette`, `silhouette_min_match`,
   `budget`, `pivot`, `facing`, `views`, `must_read_as`.
2. **Reference candidates** (agent) — 3–4 turnarounds (front, 3/4, side, back)
   plus solid silhouettes, on one desk post.
3. **Pick and mark up** (human) — choose one; circle changes and add a note to
   each circle. The approved image goes in `ref/` and is locked.
4. **Read-back** (agent) — `readback.md`: parts, colours, proportions,
   `[QUESTION]` lines. The human corrects it; corrections stay in the file.
5. **Blockout at true scale** (agent) — grey shapes next to the player and
   cast (`forge lineup`). Size is settled here, while change is free.
6. **Build** (agent) — sprite with rotations, or a 3D model from the turnaround.
7. **Render-back and checks** (automatic) — `forge model-review <asset>`
   renders the build with the fixed camera rig and writes `review/checks.json`:
   height, silhouette match, palette, budget, pivot, plus an in-game shot at
   real zoom. The agent fixes failures before showing anything.
8. **Approve** (human) — `post-review` puts the comparison sheet, in-game shot,
   checks and read-back on the desk. Approve or Request changes, with marks.
   `forge review apply` records it; approved renders become the baseline, so
   later changes show as a diff.

AI-drawn turnarounds are drawn, not measured. Exact proportions come from the
card's numbers, not from pixels in the reference.

## Style layer
Three checks, three owners: **shape** (silhouette, size — automatic),
**style** (palette, outline, light, materials, detail — the agent scores
against `design/style/style-bible.md` and the anchors; under 4 is regenerated
before you see it), **final** (beauty, mood, the fantasy — only you).
Generation settings are locked in `design/style/generation.yaml` so the 50th
asset matches the first.

## Same loop, other asset types
- **Animation** (`animation-sheet`): `anim.yaml` → frames → `forge anim-review`
  (timing, steady size, foot slide, loop seam, hit frame) → desk plays it at
  1x and 0.5x next to the strip.
- **UI** (`ui-screen`): `design/ui/<screen>.yaml` → screen → `game ui-check`
  (overflow, contrast, touch size, pseudo-localization) → desk.
- **Story** (only when `modules.story` is on): `design/story/` bible and
  dialogue files; lines live in data, never in code.
