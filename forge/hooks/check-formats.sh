#!/usr/bin/env bash
# PreToolUse (Edit|Write|MultiEdit): game code needs an approved teach-back.
# An edit under repos/<g>/src/** (or games/<g>/src/**, or a task worktree's src/) is allowed only when
#  1. `awo task list --status running --json` has a running task whose targets include <g>
#     (awo refuses to start a task whose requirement isn't approved), or
#  2. <game>/.forge/active.json names a requirement that `awo req show <id> --json` reports as approved
#     (written by the teach-back skill; without awo installed its "teachBack": "approved" is trusted).
# Everything else passes. Exit 2 blocks the edit and tells the agent why. FORGE_HOOKS=off disables.
[ "${FORGE_HOOKS:-on}" = "off" ] && exit 0
. "$(dirname "$0")/lib.sh"
gf_read_input
file=$(gf_json .tool_input.file_path)
[ -n "$file" ] || exit 0
case $file in /*) ;; *) file="$(gf_json .cwd)/$file" ;; esac
real=$(gf_realpath "$file")
gf_classify "$real" || exit 0
case $GF_REL in src/*) ;; *) exit 0 ;; esac

gf_teachback_ok "$GF_GAME" "$GF_ROOT" && exit 0

if gf_has_awo; then how="no running awo task targets \"$GF_GAME\""; else how="awo is not installed and $GF_GAME/.forge/active.json has no approved teach-back"; fi
cat >&2 <<MSG
Blocked: $file is game code in "$GF_GAME", but there is no approved teach-back ($how).
Write the teach-back (forge/templates/teach-back.md) into the requirement, ask the human to approve it
(awo req approve <GF-R#>), then start the work with: awo task run <GF-T#>   (task targets must include $GF_GAME).
Design files (design/**) can be edited without it. A human doing a one-off edit can set FORGE_HOOKS=off.
MSG
exit 2
