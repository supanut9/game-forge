---
id: post-review
name: Post a review
description: 'Post sheets, shots, clips and checks to the game''s review desk artifact, then read the human''s decision and marks back into the game repo'
requires:
  connectors: []
  rules: [baselines-need-human, ask-human-about-taste, evidence-not-claims]
summary: '`forge review prepare` → upload images with the Artifact tool → `ArtifactData set` reviews/<asset>-v<n> → later `ArtifactData get` → feedback.json → `forge review apply`.'
---

## When to use
Whenever the human must look at something: model sheets, lineups, animation
strips, audio options, UI screens, look mockups, greybox maps. Never ask for a
visual or audio decision in chat when the desk can show it.

The desk is an artifact made once per game by `new-game`; its URL is
`reviewDesk` in `repos/<game>/game.config.json`. If it is empty, run that step
of `new-game` first.

## Steps
### Part 1 · Post
1. Write `<asset>/review/review.yaml` from the review template. `<asset>` is the
   asset folder, for example `repos/<game>/design/characters/ember-knight`.
   Fill `asset`, `title`, `kind` (character, enemy, item, anim, audio, ui, map),
   `version` (one more than the last post), `agentNote`, `images` (key, label,
   file, kind image|strip|audio, frames and fps for strips), `checks`, and
   `readback`. Checks come from the kit's check output, never typed by hand.
2. Run `forge review prepare <asset>`. It validates the review and writes
   `<asset>/review/post.json`. Fix every error it reports.
3. Upload the images with your **Artifact** tool: `action: publish`,
   `url: <reviewDesk>`, `asset: true`, `file_paths:` every local path in
   `post.json` — each `images[].file`, and for audio entries each
   `images[].options[].file` and `images[].options[].spectrogram` (up to 25 per
   call). The result gives each file's asset `id`.
4. Build the desk document from `post.json`: replace every local path with its
   asset id (`images[].file` → `id`, `options[].file` → `id`,
   `options[].spectrogram` → the spectrogram's id), keep `status: "waiting"`,
   `postedAt` and `feedback: null` as prepare wrote them. Save it as
   `.forge-cache/review/<asset-name>-v<n>.json`.
5. Write it with your **ArtifactData** tool: `action: set`, `url: <reviewDesk>`,
   `collection: reviews`, `doc_id: <asset-name>-v<n>` (for example
   `ember-knight-v4`), `file_path:` the file from step 4.
6. Tell the human the desk link and what to decide. Note the post on the task:
   `awo task event <T> note --message "posted desk:<asset-name>-v<n>"`.

### Part 2 · Read the decision
1. **ArtifactData** `action: get`, `url: <reviewDesk>`, `collection: reviews`,
   `doc_id: <asset-name>-v<n>`. If `feedback` is still `null`, the human has not
   decided yet; stop and say so. Do not guess.
2. Save the document's `feedback` object (format `markup/v1`: decision,
   comment, marks, markedImages, choices) to `<asset>/review/feedback.json`.
3. For each id in `markedImages`, fetch the marked image with your **Artifact**
   tool (`action: read`, `url: <reviewDesk>`, `path: <asset id>`) and look at
   it next to each mark's `note`. Read both: a faint circle is easy to miss.
4. Run `forge review apply <asset>`. On `approve` it records the decision and
   promotes the approved renders; on `changes` it lists the marks to fix.
5. Record the decision as evidence:
   `awo task evidence <T> --criterion <n> --kind manual --ref "desk:<asset-name>-v<n>"`.
6. On `changes`, fix each mark, re-run the checks, and post again as `v<n+1>`.

## Done when
- The desk shows the post with status `waiting`, or
- the decision is saved to `feedback.json`, `forge review apply` ran, and the
  decision is recorded as task evidence.
