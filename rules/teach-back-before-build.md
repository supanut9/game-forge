---
id: teach-back-before-build
name: Teach back before building
appliesTo: [task_execution, requirement]
severity: required
summary: before editing a game's `src/`, write the teach-back (two examples, one non-example, assumptions) into the awo requirement; the human's `awo req approve` is the go signal, and a hook blocks `src/` edits without it.
---

Before any code change to `repos/<game>/src/**`, the agent restates the ticket
in its own words using `forge/templates/teach-back.md`:

- what it will build, in one or two lines, with the numbers;
- two examples of the behaviour;
- one non-example (what it will not do), naming the design file that says so;
- every guess, tagged `[ASSUMPTION]`, with a recommended answer.

The teach-back goes into the awo requirement for the ticket, not into chat.
Then `awo req propose <R>`. The human reads it and runs `awo req approve <R>`.
Most mismatches are caught here, while fixing them is still cheap.

Tickets that touch feel or look, or that conflict with a design file, always
wait for that approval. Pure refactors and bug fixes with a failing replay still
need an approved requirement, but the teach-back can be one line.

## How it is checked
- The `check-formats` hook (`forge/hooks/check-formats.sh`, PreToolUse on
  Edit/Write) blocks edits under `repos/<game>/src/**` unless a running awo task
  belongs to an approved requirement. Its fallback is
  `repos/<game>/.forge/active.json`, which only the skill that verified the
  approval writes. Never write that file by hand.
- awo refuses `awo goal new --from <R>` for an unapproved requirement, so no
  task can start from one.
- `forge spec-check` validates the teach-back section against its template.
