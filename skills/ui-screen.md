---
id: ui-screen
name: UI screen
description: Build a menu or HUD screen from its spec, capture it at each target resolution, run ui-check, post for review
requires:
  connectors: []
  rules: [teach-back-before-build, formats-are-schemas, baselines-need-human]
summary: design/ui spec → screen in src/ui → `game ui-check` (overflow, contrast, touch size, pseudo-localization) → `game shot` → post to the desk.
---

## When to use
Building or changing any menu, dialog or HUD screen.

## Steps
1. Read the screen spec in `repos/<game>/design/ui/<screen>.yaml` (text
   wireframe, states: empty, normal, error, loading; flow links) and
   `design/style/ui-rules.md`. If there is no spec, write one from the
   ui-screen template and get it approved first.
2. Make sure the ticket's teach-back is approved (`teach-back`).
3. Build the screen in `src/ui/`. Expose its nodes through the game's `ui()`
   (id, text, x, y, w, h, fontPx, fg, bg, screen, links) so checks can read it.
   Text comes from data, not code.
4. Run `game ui-check`: text overflow, contrast, touch target size,
   pseudo-localization (+30% text), glyphs for localized languages, every flow
   link reachable. Fix failures and re-run.
5. Capture each state at each target resolution with `game shot <scene>`.
6. Post the shots with `post-review` (kind `ui`). On approve,
   `forge review apply` updates the baselines.

## Done when
- `game ui-check` passes and `game verify` is measured green by awo.
- The desk decision is `approve` and applied.
