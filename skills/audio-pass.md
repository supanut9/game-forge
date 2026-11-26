---
id: audio-pass
name: Audio pass
description: Produce sound effects and music from their cards, measure them with forge audio-check, post A/B options to the desk; the human listens
requires:
  connectors: []
  rules: [ask-human-about-taste, assets-have-provenance, formats-are-schemas]
summary: sfx/music cards → 2–3 options → `forge audio-check` (loudness, peak, length, loop seam) → A/B on the desk. The agent can't hear; your ears decide.
---

## When to use
When a sound effect family or a music cue has a card in
`repos/<game>/design/audio/` and needs sound, or when a sound is replaced.

## Steps
1. Read `design/audio/audio-bible.md` (mood words, instruments, loudness
   targets, what sound means in this game) and the card
   (`design/audio/sfx/<name>.yaml` or `design/audio/music/<name>.yaml`, from
   the sfx or music template). `forge spec-check` the card.
2. Make 2–3 options per card with the locked audio tool, or take supplied
   files. Check the tool's current licence terms first and note them.
   Keep options in `.forge-cache/`.
3. Trim silence and normalize loudness.
4. Run `forge audio-check <files>`: loudness and peak in target, length, no
   clicks at loop seams, format and sample rate, enough variations. It also
   writes a spectrogram image per file. Fix failures and re-run.
5. Post the passing options with `post-review` (kind `audio`, images of kind
   `audio` plus the spectrograms). Tell the human to listen A/B, and in
   context over gameplay where it matters.
6. On approve: `forge review apply`, then `asset-import`.

## Done when
- `forge audio-check` passes for the chosen option.
- The human's choice is applied from the desk, and the file has a manifest
  entry with its licence.
