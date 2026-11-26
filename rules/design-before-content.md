---
id: design-before-content
name: Design before content
appliesTo: [requirement, goal, task_execution]
severity: required
summary: build only from approved design files — no characters, maps or art before the D2 toy gate is approved, and no production ticket without a link to an approved design file; fix a wrong design in the design stage, not with more tickets.
---

The design stage (D1 Pitch → D2 Toy → D3 Feel → D4 Look → D5 Cast → D6 Greybox
→ vertical slice) runs before production. Each gate is an awo requirement; the
human's `awo req approve` passes it. See `instructions/design-stage.md`.

## What this rule forbids
- Content (characters, enemies, items, maps, final art, audio) before the D2 toy
  gate is approved. If the main action is not fun with grey boxes, change the
  action, not the content.
- Starting a gate before the previous one is approved.
- A production ticket that does not link the approved design file it builds
  from (`design/...` path in the requirement).
- Patching a design problem with more tickets. If a playtest shows the design is
  wrong, reopen the design step for that part.

## How it is checked
- `awo context` and `awo req list` show which gate requirements are approved.
- Code review refuses `data/` or `src/` changes built from a spec card that is
  not `approved`.
- The `check-formats` hook blocks `src/` edits without an approved requirement.
- Code review refuses a requirement with no `design/` link.
