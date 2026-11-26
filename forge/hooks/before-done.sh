#!/usr/bin/env bash
# Stop: don't let the agent finish with broken specs or a red game.
#  - forge spec-check --changed from the hub: hub files plus every game repo and task worktree with changes
#    (includes the decisions rule: an approved spec changed without a decisions.md entry fails)
#  - game verify --quick in each game whose uncommitted changes touch more than design/
# Exits 0 at once when stop_hook_active is true (Claude is already continuing because of this hook).
[ "${FORGE_HOOKS:-on}" = "off" ] && exit 0
. "$(dirname "$0")/lib.sh"
gf_read_input
[ "$(gf_json .stop_hook_active)" = "true" ] && exit 0

fail=""
out=$(cd "$GF_HUB" && gf_forge spec-check --changed --quiet --root "$GF_HUB" 2>&1)
if [ $? -ne 0 ]; then
  fail="forge spec-check --changed failed:
$(gf_tail "$out" 30)"
fi

# Game roots: games/*, repos/* (symlinks resolved) and task worktrees, deduped.
seen=" "
for d in "$GF_HUB"/games/* "$GF_HUB"/repos/* "$GF_HUB"/repos/.worktrees/*/*; do
  [ -d "$d" ] || continue
  root=$(cd "$d" && pwd -P)
  case $seen in *" $root "*) continue ;; esac
  seen="$seen$root "
  [ -f "$root/game.config.json" ] || continue
  changes=$(git -C "$root" status --porcelain --untracked-files=all 2>/dev/null) || continue
  [ -n "$changes" ] || continue
  # Only design files changed → spec-check above is enough.
  code=$(printf '%s\n' "$changes" | cut -c4- | grep -Ev '^"?design/' | head -n 1)
  [ -n "$code" ] || continue
  out=$(cd "$root" && gf_game verify --quick 2>&1)
  if [ $? -ne 0 ]; then
    fail="${fail:+$fail

}game verify --quick failed in ${root#"$GF_HUB"/}:
$(gf_tail "$out" 30)"
  fi
done

if [ -n "$fail" ]; then
  printf '%s\n\nNot done yet: fix the failures above, then finish. (Paste the verify summary when you report done.)\n' "$fail" >&2
  exit 2
fi
exit 0
