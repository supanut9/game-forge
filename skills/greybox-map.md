---
id: greybox-map
name: Greybox map
description: D6 — write each level as text tiles with a beat chart, then prove routes are reachable with the D3 numbers and there are no softlocks
requires:
  connectors: []
  rules: [design-before-content, formats-are-schemas, numbers-in-data]
summary: D6 — text tile maps + beat charts in design/maps/, checked for reachability, softlocks and pacing before any art.
---

## When to use
At D6, and for every new level after that. Only after D3 feel numbers are
approved: reachability depends on them.

## Steps
1. Ask the human what the level is for and its beats: teach, test, twist,
   reward.
2. Write `repos/<game>/design/maps/<level>.txt` (text tiles, with a legend
   line: `P` start, `G` goal, `#` solid, `^` spikes, `E` enemy, `.` air) and
   `design/maps/<level>.yaml` (beat chart and required routes) from the map
   template.
3. `forge spec-check repos/<game>/design/maps/<level>.yaml`.
4. Load the map as a level in the game (the level loader reads
   `design/maps/` or a copy in `data/`), so `game reset --level <level>` works.
5. Write one scenario per required route (`level: <level>`) that drives the
   player along it with the D3 numbers and asserts it reaches the goal. Run
   `game test`.
6. Run `game sweep` with the level to look for softlocks (runs that never end)
   and report time to the first enemy and between fights.
7. Write the reachability and pacing report into the D6 requirement, then let
   the human play the grey version.

## Done when
- Every map passes `forge spec-check`.
- Every required route has a passing scenario; the sweep reports zero
  softlocks.
- The human has played the grey level and the report is in the requirement.
