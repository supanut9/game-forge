# Shared helpers for the Game Forge Claude Code hooks. Sourced, not executed.
# POSIX-ish bash; needs bun (and uses jq when present).

GF_HOOKS_DIR=$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd -P)

# realpath that also works for files that don't exist yet (PreToolUse Write).
gf_realpath() {
  _p=$1
  case $_p in /*) ;; *) _p="$PWD/$_p" ;; esac
  _dir=$(dirname "$_p"); _base=$(basename "$_p"); _tail=""
  while [ ! -d "$_dir" ]; do
    _tail="/$(basename "$_dir")$_tail"; _dir=$(dirname "$_dir")
  done
  _dir=$(cd "$_dir" && pwd -P)
  [ "$_dir" = "/" ] && _dir=""
  printf '%s%s/%s\n' "$_dir" "$_tail" "$_base"
}

# The hub: $CLAUDE_PROJECT_DIR, else the folder two levels above this script.
GF_HUB=$(cd "${CLAUDE_PROJECT_DIR:-$GF_HOOKS_DIR/../..}" 2>/dev/null && pwd -P)

# Read the hook's JSON from stdin once.
gf_read_input() { GF_INPUT=$(cat); }

# gf_json <.dotted.path> [json]: print a scalar from the hook input (or the given JSON); empty if missing.
gf_json() {
  _json=${2-$GF_INPUT}
  if command -v jq >/dev/null 2>&1; then
    printf '%s' "$_json" | jq -r "$1 // empty" 2>/dev/null
  else
    printf '%s' "$_json" | GF_Q="$1" bun -e 'const t=await Bun.stdin.text();let d;try{d=JSON.parse(t)}catch{process.exit(0)}const v=process.env.GF_Q.split(".").filter(Boolean).reduce((o,k)=>o==null?o:o[k],d);if(v!=null&&v!==false)console.log(v)' 2>/dev/null
  fi
}

# gf_classify <real path>: set GF_GAME, GF_ROOT (real game repo or task worktree root), GF_REL.
# Accepts repos/<g>/…, games/<g>/… and repos/.worktrees/<g>/<task>/… under the hub (already realpath'd).
gf_classify() {
  GF_GAME=""; GF_ROOT=""; GF_REL=""
  _f=$1
  case $_f in
    "$GF_HUB"/repos/.worktrees/*/*/*)
      _r=${_f#"$GF_HUB"/repos/.worktrees/}; GF_GAME=${_r%%/*}; _r=${_r#*/}; _t=${_r%%/*}; GF_REL=${_r#*/}
      GF_ROOT="$GF_HUB/repos/.worktrees/$GF_GAME/$_t" ;;
    "$GF_HUB"/games/*/*)
      _r=${_f#"$GF_HUB"/games/}; GF_GAME=${_r%%/*}; GF_REL=${_r#*/}; GF_ROOT="$GF_HUB/games/$GF_GAME" ;;
    "$GF_HUB"/repos/*/*)
      _r=${_f#"$GF_HUB"/repos/}; GF_GAME=${_r%%/*}; GF_REL=${_r#*/}; GF_ROOT="$GF_HUB/repos/$GF_GAME" ;;
    *) return 1 ;;
  esac
  case $GF_GAME in .*|"") GF_GAME=""; GF_ROOT=""; GF_REL=""; return 1 ;; esac
  return 0
}

# Run the kit CLIs. `forge` prefers the hub's kit source (a different `forge`, e.g. Foundry's, may be on PATH);
# `game` prefers the game's own pinned kit. Both fall back to PATH.
gf_forge() {
  if [ -f "$GF_HUB/kit/src/cli/forge.ts" ]; then bun "$GF_HUB/kit/src/cli/forge.ts" "$@"
  elif [ -n "${GF_ROOT:-}" ] && [ -x "$GF_ROOT/node_modules/.bin/forge" ]; then "$GF_ROOT/node_modules/.bin/forge" "$@"
  elif [ -x "$GF_HUB/node_modules/.bin/forge" ]; then "$GF_HUB/node_modules/.bin/forge" "$@"
  elif command -v forge >/dev/null 2>&1; then forge "$@"
  else echo "forge CLI not found: install @supanut9/game-forge-kit or keep kit/ in the hub" >&2; return 127
  fi
}
gf_game() {
  if [ -x "./node_modules/.bin/game" ]; then ./node_modules/.bin/game "$@"
  elif [ -f "$GF_HUB/kit/src/cli/game.ts" ]; then bun "$GF_HUB/kit/src/cli/game.ts" "$@"
  elif command -v game >/dev/null 2>&1; then game "$@"
  else echo "game CLI not found: run bun install in the game repo" >&2; return 127
  fi
}

gf_awo() {
  if command -v awo >/dev/null 2>&1; then (cd "$GF_HUB" && awo "$@")
  elif [ -x "$GF_HUB/node_modules/.bin/awo" ]; then (cd "$GF_HUB" && "$GF_HUB/node_modules/.bin/awo" "$@")
  else return 127
  fi
}
gf_has_awo() { command -v awo >/dev/null 2>&1 || [ -x "$GF_HUB/node_modules/.bin/awo" ]; }

# gf_running_task_for <game>: print the id of a running awo task whose targets include <game>.
gf_running_task_for() {
  _tasks=$(gf_awo task list --status running --json 2>/dev/null) || return 1
  if command -v jq >/dev/null 2>&1; then
    printf '%s' "$_tasks" | jq -r --arg g "$1" '[.[] | select(.status == "running" and ((.targets // []) | index($g)))][0].id // empty' 2>/dev/null
  else
    printf '%s' "$_tasks" | GF_G="$1" bun -e 'const d=JSON.parse(await Bun.stdin.text());const t=d.find(x=>x.status==="running"&&(x.targets||[]).includes(process.env.GF_G));if(t)console.log(t.id)' 2>/dev/null
  fi
}

# gf_teachback_ok <game> <root>: 0 when edits to the game's src/ are allowed.
#  1. awo reports a running task targeting the game (awo only starts tasks of approved requirements), or
#  2. <root>/.forge/active.json (or repos/<game>/.forge/active.json) names a requirement awo shows as approved
#     (without awo installed, its "teachBack": "approved" is trusted).
gf_teachback_ok() {
  if gf_has_awo; then
    _id=$(gf_running_task_for "$1")
    [ -n "$_id" ] && { GF_TASK=$_id; return 0; }
  fi
  for _a in "$2/.forge/active.json" "$GF_HUB/repos/$1/.forge/active.json" "$GF_HUB/games/$1/.forge/active.json"; do
    [ -f "$_a" ] || continue
    _active=$(cat "$_a")
    _req=$(gf_json .requirement "$_active")
    if gf_has_awo; then
      [ -n "$_req" ] || continue
      _st=$(gf_awo req show "$_req" --json 2>/dev/null)
      [ "$(gf_json .status "$_st")" = "approved" ] && { GF_TASK=$_req; return 0; }
    else
      [ "$(gf_json .teachBack "$_active")" = "approved" ] && { GF_TASK=${_req:-active.json}; return 0; }
    fi
  done
  return 1
}

# Last N lines of a command's output, for short hook messages.
gf_tail() { printf '%s\n' "$1" | tail -n "${2:-30}"; }
