---
id: formats-are-schemas
name: Every design file follows its format
appliesTo: [task_execution, design]
severity: required
summary: 'every design file starts from its blank copy in `forge/templates/`, carries a `format: <name>/v<n>` line, and must pass `forge spec-check`; never invent a new layout for a known file type.'
---

Formats are written once, in two places:

- `forge/templates/` holds a blank copy of every file type (pitch, loop, feel,
  style-bible, generation, card, readback, anim, sfx, music, ui-screen,
  dialogue, teach-back, review, scenario, game-config …).
- `forge/schemas/*.schema.json` defines exactly which fields each one needs.

To make a new design file, copy its template. Do not write one from memory.
To change a format, change the template and the schema together and bump the
version (`card/v1` → `card/v2`).

## Status on specs
Spec cards and design files carry `status: draft | proposed | approved`.
Only `approved` specs are built. Changing an approved spec needs a dated line in
`design/decisions.md` with the reason.

## How it is checked
- The `after-edit` hook runs `forge spec-check <file>` after every edit to a
  file under `repos/<game>/design/**` or any file with a `format:` line. A
  failure is fed straight back (exit 2).
- The `before-done` hook runs `forge spec-check --changed` before a session can
  finish.
- `forge spec-check --all` checks a whole game; CI runs it too.
- spec-check fails a broken file and an `approved` card with no reviewer
  decision, and flags files still on an old format version.
- Code review refuses a change to an approved spec with no `decisions.md` entry.
