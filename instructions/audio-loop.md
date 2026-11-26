---
id: audio-loop
name: Audio loop
description: How sound effects and music go from audio bible to approved file — cards, options, measured checks, A/B on the desk; the agent cannot hear
owner: audio-wrangler
appliesTo: [GF-T]
summary: Audio loop — audio bible + cards → 2–3 options → `forge audio-check` → A/B on the desk → `forge review apply` → `forge asset import`.
---

The agent cannot hear. It filters with measurements and a spectrogram picture;
the human's ears decide everything that matters.

## Files
- `design/audio/audio-bible.md` — mood words, instrument palette, loudness
  targets, what sound means in this game.
- `design/audio/sfx/<family>.yaml` — one card per sound-effect family: event,
  length, variations, priority.
- `design/audio/music/<cue>.yaml` — one card per music cue: event, length,
  loop points, bpm.

All from `forge/templates/`, all checked by `forge spec-check`.

## Steps (skill `audio-pass`)
1. Write or update the card; spec-check it.
2. Make 2–3 options with the locked audio tool, or take supplied files.
   Trim silence, normalize loudness. Options stay in `.forge-cache/`.
3. `forge audio-check <files>` — loudness and peak in target, length, no clicks
   at loop seams, format and sample rate, enough variations so repeats do not
   sound robotic. Writes a spectrogram per file. Fix failures first.
4. `post-review` with kind `audio`. The desk plays the options A/B, and the
   human listens in context over gameplay where it matters.
5. On approve: `forge review apply`, then `forge asset import` (rule:
   `assets-have-provenance`).

## Licences
AI audio terms differ a lot between tools and change often. Check the tool's
current terms before choosing it, and record the licence and the date you
checked in the manifest entry. Voice acting with AI is a separate opt-in
(`modules.voice` in `game.config.json`) with its own licence check.
