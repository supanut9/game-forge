#!/usr/bin/env bash
# PostToolUse (Edit|Write|MultiEdit): check the file that was just edited.
#  - design files (repos/<g>/design/**, game.config.json, GAME.md, any file with a `format:` key) → forge spec-check <file>
#  - game code and tests (repos/<g>/src|data|scenarios/**)                                         → game test --fast in that game
# Paths may arrive as repos/<g>/…, games/<g>/… or repos/.worktrees/<g>/<task>/… (symlinks resolved).
# Exit 2 + stderr feeds the failure straight back to the agent. FORGE_HOOKS=off disables.
[ "${FORGE_HOOKS:-on}" = "off" ] && exit 0
. "$(dirname "$0")/lib.sh"
gf_read_input
file=$(gf_json .tool_input.file_path)
[ -n "$file" ] || exit 0
case $file in /*) ;; *) file="$(gf_json .cwd)/$file" ;; esac
real=$(gf_realpath "$file")
[ -f "$real" ] || exit 0

gf_classify "$real" || true
fail=""

spec=0
case $GF_REL in design/*) spec=1 ;; esac
case $(basename "$real") in game.config.json|GAME.md) spec=1 ;; esac
case $real in
  *.json|*.yaml|*.yml|*.md|*.markdown)
    if [ $spec = 0 ] && head -c 4000 "$real" | grep -Eq '^[[:space:]]*"?format"?[[:space:]]*:[[:space:]]*"?[a-z][a-z0-9-]*/v[0-9]'; then spec=1; fi ;;
  *.txt) ;;
  *) spec=0 ;;
esac
if [ $spec = 1 ]; then
  out=$(cd "$GF_HUB" && gf_forge spec-check --quiet "$real" 2>&1)
  if [ $? -ne 0 ]; then
    fail="spec-check failed for $file:
$(gf_tail "$out" 25)
Fix the fields above (blank copy with comments: forge/templates/, exact fields: forge/schemas/)."
  fi
fi

if [ -n "$GF_ROOT" ] && [ -f "$GF_ROOT/game.config.json" ]; then
  case $GF_REL in
    src/*|data/*|scenarios/*)
      out=$(cd "$GF_ROOT" && gf_game test --fast 2>&1)
      if [ $? -ne 0 ]; then
        fail="${fail:+$fail

}game test --fast failed in $GF_GAME after editing $GF_REL:
$(gf_tail "$out" 30)
Fix the code (or the scenario, if the design changed) before moving on."
      fi ;;
  esac
fi

if [ -n "$fail" ]; then
  printf '%s\n' "$fail" >&2
  exit 2
fi
exit 0
