---
id: assets-have-provenance
name: Every asset has provenance
appliesTo: [task_execution, release]
severity: required
summary: every file in a game's `assets/` has an entry in `assets/manifest.json` (source, tool, model, prompt, seed, refs, licence, approval, disclosure); add it with `forge asset add|import`, check it with `forge asset check`.
---

Each processed file under `repos/<game>/assets/` has one manifest entry:

```json
{
  "file": "processed/ember-knight/idle.png",
  "spec": "design/characters/ember-knight/card.yaml",
  "source": "ai",
  "tool": "<tool>", "model": "<model+version>", "plan": "<plan name>",
  "prompt": "…", "seed": 41872,
  "refs": ["anchors/hero-key.png"],
  "licence": "commercial ok (terms checked <date>)",
  "approved": "desk:ember-knight-v4",
  "disclosure": "pre-generated"
}
```

`source` is `ai`, `hand` or `library`. The manifest feeds the licence check,
the store AI-content disclosure (`forge disclosure`), and regenerating a file
later.

## Storage
- Approved, processed files are committed and tracked by Git LFS
  (`.gitattributes` comes with the skeleton).
- Raw candidates stay in `.forge-cache/` and are never committed. Any candidate
  can be regenerated from its manifest entry.

## How it is checked
- `forge asset check` fails on a file with no entry, an entry with no file, a
  missing licence, or an AI asset with no tool/model/prompt.
- `game verify` and CI run `forge asset check`.
- `forge disclosure` refuses to draft when the manifest has gaps.
