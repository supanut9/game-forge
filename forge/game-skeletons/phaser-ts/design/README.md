# design/

Every design decision for this game lives here, one file per format (pitch, loop, feel, style, cards, maps …).

`forge new-game` copies the blank templates from the workspace's `forge/templates/` into this folder.
Start any other design file from its template too; `forge spec-check` validates it against `forge/schemas/`.
Each file has a `status` (draft, proposed, approved); only approved specs get built.
