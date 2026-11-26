---
id: ask-human-about-taste
name: Ask the human about taste, decide the rest
appliesTo: [all]
severity: required
summary: fun, feel, look, art direction, scope and anything that contradicts GAME.md are the human's call — ask with 2–3 options and a recommendation; decide file layout, tests, refactors and in-range balance yourself.
---

## Ask the human
- Is this fun? Does it feel right?
- Art direction and any new visual or audio style.
- Adding or cutting scope.
- Anything that contradicts `GAME.md` or an approved design file.
- Approving screenshot baselines, reference images and review posts.

Ask with multiple choice: 2–3 options, recommended option first, at most 5
questions per round. For feel or look, show playable or visible variants
(`variants` skill) instead of describing them.

## Decide alone
- File layout, naming, refactors.
- Which tests to add.
- Library choice inside the pinned stack.
- Bug fixes that have a failing replay.
- Balance tweaks inside the ranges `GAME.md` sets.

## Never guess silently
A guess you have to make gets an `[ASSUMPTION]` tag in the file where it lives
and a line in `design/open-questions.md` until the human clears it.

## How it is checked
- Every design gate's checklist includes "`design/open-questions.md` has no
  open items"; the human checks it before `awo req approve`.
- The teach-back lists every `[ASSUMPTION]`; the human approves it with
  `awo req approve` (`teach-back-before-build`).
- Taste decisions arrive as review desk feedback (`review/feedback.json`), never
  as an agent's own note.
