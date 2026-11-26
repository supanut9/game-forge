---
id: design-interview
name: Design interview
description: D1 — question the human with multiple-choice rounds and write the pitch and open questions from their answers only
requires:
  connectors: []
  rules: [ask-human-about-taste, formats-are-schemas, design-before-content]
summary: D1 — ask multiple-choice questions (recommended first, max 5 a round), write design/00-pitch.md + open-questions.md, play the game back in three sentences.
---

## When to use
At D1 (Pitch and references) for a new game, and again at the start of any big
new area (a new mode, a new biome). Also whenever a design file has a gap that
only the human can fill.

## Steps
1. Read `repos/<game>/GAME.md` (if it has anything) and the D1 requirement
   (`awo req show <R>`).
2. Copy the blank formats: `forge/templates/` pitch template to
   `repos/<game>/design/00-pitch.md`, and create `design/open-questions.md`
   and `design/glossary.md` from their templates.
3. Ask in rounds. Each round has at most 5 questions. Each question is multiple
   choice with 2–4 options, the recommended option first and marked, plus
   "other". Cover, in this order:
   - the player fantasy (one sentence);
   - 2–3 reference games, each with what to take from it
     ("A's movement + B's progression + C's look");
   - platform and input (browser, desktop, mobile; keyboard, pad, touch);
   - session length;
   - what is out of scope.
4. Write only what the human answered. Anything still unknown goes in
   `open-questions.md`. Any guess you must make to keep going gets an
   `[ASSUMPTION]` tag in the file and a line in `open-questions.md`.
5. Run `forge spec-check repos/<game>/design/00-pitch.md` and fix every error.
6. Write the playback into the D1 requirement: the game in three sentences, in
   plain words, plus the reference list.
7. `awo req propose <R>` and tell the human what to read.

## Done when
- `00-pitch.md` passes `forge spec-check` and has `status: proposed`.
- `open-questions.md` lists every unknown and assumption.
- The three-sentence playback is in the requirement, waiting for the human's
  `awo req approve`.
