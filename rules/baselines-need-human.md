---
id: baselines-need-human
name: Baselines and approvals belong to a human
appliesTo: [task_execution, review, task_completion]
severity: required
summary: never create or update files in a game's `baselines/`, a locked `ref/` image, or an `approved` status on your own; only a human decision on the review desk or a human-run gate does that.
---

Screenshot baselines in `repos/<game>/baselines/`, locked reference images in
`design/**/ref/`, and approved renders are what every later check compares
against. If the agent could approve them, a visual regression would look like a
pass.

## What needs a human decision
- Adding or replacing any file in `baselines/`.
- Replacing a locked `ref/` image.
- Setting a spec, card or review to `approved`.
- Design gates D1–D6 and the vertical slice (`awo req approve`).
- The playtest verdict on a goal (`awo goal verdict`).

## How a decision reaches the repo
1. The agent posts the work with `post-review`.
2. The human presses Approve or Request changes on the game's review desk.
3. The agent saves the decision to `<asset>/review/feedback.json` and runs
   `forge review apply`. Only `review apply` with `decision: approve` may move
   new renders into `baselines/` or set `approved`.
4. The decision is recorded as task evidence:
   `awo task evidence <T> --criterion <n> --kind manual --ref "desk:<asset>-v<n>"`.

## How it is checked
- `forge spec-check` fails a card marked `approved` with no matching approve
  decision in its `review/feedback.json`.
- Code review: a diff that touches `baselines/` without a `review apply` in the
  task's run log is refused.
- awo refuses `awo req approve` and `awo goal verdict` from an agent unless a
  person is named with `--delegated-by` and `--instruction`.
