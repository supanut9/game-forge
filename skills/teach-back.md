---
id: teach-back
name: Teach back
description: Restate a ticket in the requirement before building — two examples, one non-example, assumptions — and wait for the human's approval
requires:
  connectors: []
  rules: [teach-back-before-build, ask-human-about-taste, formats-are-schemas]
summary: write "what I will build" (two examples, one non-example, [ASSUMPTION]s) into the awo requirement, propose it, wait for `awo req approve`.
---

## When to use
Before any change to `repos/<game>/src/**` for a ticket, and before any design
gate build (D2 toy, D3 variants, vertical slice).

## Steps
1. Read the ticket (`awo req show <R>`), `repos/<game>/GAME.md`, and every
   design file the ticket links.
2. Copy `forge/templates/teach-back.md` into the requirement body under
   `## Teach-back`. Fill it:
   - **What I will build**: one or two lines, with numbers and the design file
     they come from ("move 6 tiles over 8 frames, `02-feel.yaml`").
   - **Example 1** and **Example 2**: concrete situations and what happens.
   - **NOT**: one non-example, citing the design file or `is_not` line.
   - **[ASSUMPTION]** lines: every guess, each with a recommended answer and
     the pillar that supports it.
   - **Plan**: files that change, numbers that go in `data/`, scenarios that
     prove it.
3. If the ticket touches feel or look, or conflicts with a design file, end
   with "Waiting for your OK: this ticket changes feel/look".
4. Write the acceptance criteria under `## Draft acceptance criteria` as
   checks the game can run (scenario asserts), not adjectives.
5. `awo req propose <R>`. Tell the human what to read.
6. Wait. The human runs `awo req approve <R>` or `awo req reject <R> --why "…"`.
   On reject, rewrite and propose again.

## Done when
- The requirement has a filled teach-back and checkable criteria, and the
  human has approved it. Only then may `src/` be edited (the `check-formats`
  hook enforces this).
