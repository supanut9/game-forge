import { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

/** Folders never searched by --all (and ignored by --changed). */
export const SKIP_DIRS = new Set(["node_modules", ".git", "reports", ".forge-cache", ".worktrees", ".workspace", "dist"]);
export const CHECK_EXT = /\.(json|ya?ml|md|markdown|txt)$/i;

/** realpath that also works for paths that don't exist yet (resolves the nearest existing parent). */
export function realpathLoose(p: string): string {
  const abs = resolve(p);
  try {
    return realpathSync(abs);
  } catch {
    const parent = dirname(abs);
    if (parent === abs) return abs;
    return join(realpathLoose(parent), abs.slice(parent.length + (parent.endsWith(sep) ? 0 : 1)));
  }
}

export function isHub(dir: string): boolean {
  return existsSync(join(dir, ".workspace", "manifest.json"));
}

/** Walk up from `from` to the awo hub (folder with .workspace/manifest.json). */
export function findHubFrom(from: string): string | null {
  let dir = realpathLoose(from);
  for (;;) {
    if (isHub(dir)) return dir;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

export interface GamePath {
  game: string;
  /** Real path of the game repo or task worktree root. */
  root: string;
  /** Path inside the game root. */
  rel: string;
}

/**
 * Classify a path inside a hub as game content. Accepts repos/<g>/… (symlink to games/<g>),
 * games/<g>/… and repos/.worktrees/<g>/<task>/…, or their resolved absolute forms.
 */
export function classifyGamePath(hub: string, file: string): GamePath | null {
  const h = realpathLoose(hub);
  const p = realpathLoose(file);
  const rel = relative(h, p);
  if (rel.startsWith("..") || rel === "") return null;
  const parts = rel.split(sep);
  if (parts[0] === "repos" && parts[1] === ".worktrees" && parts.length >= 5) {
    const root = join(h, ...parts.slice(0, 4));
    return { game: parts[2]!, root, rel: parts.slice(4).join("/") };
  }
  if ((parts[0] === "games" || parts[0] === "repos") && parts.length >= 3 && parts[1] !== ".worktrees") {
    return { game: parts[1]!, root: join(h, parts[0], parts[1]!), rel: parts.slice(2).join("/") };
  }
  return null;
}

/** Every game root a hub knows about: games/*, repos/* (resolved) and repos/.worktrees/*\/*. Deduped by real path. */
export function gameRoots(hub: string): string[] {
  const out = new Set<string>();
  const add = (p: string) => {
    try {
      if (existsSync(p)) out.add(realpathSync(p));
    } catch {
      /* broken link */
    }
  };
  const list = (d: string) => {
    try {
      return readdirSync(d).filter((n) => !n.startsWith("."));
    } catch {
      return [];
    }
  };
  for (const g of list(join(hub, "games"))) add(join(hub, "games", g));
  for (const g of list(join(hub, "repos"))) add(join(hub, "repos", g));
  for (const g of list(join(hub, "repos", ".worktrees"))) {
    for (const t of list(join(hub, "repos", ".worktrees", g))) add(join(hub, "repos", ".worktrees", g, t));
  }
  return [...out].filter((p) => {
    try {
      return lstatSync(p).isDirectory();
    } catch {
      return false;
    }
  });
}

/** All candidate files under a folder (no symlink following; SKIP_DIRS pruned). */
export function walkFiles(root: string): string[] {
  const out: string[] = [];
  const visit = (dir: string) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) visit(join(dir, e.name));
      } else if (e.isFile() && CHECK_EXT.test(e.name)) out.push(join(dir, e.name));
    }
  };
  visit(root);
  return out.sort();
}

/** True if any segment of `rel` is a skipped folder. */
export function inSkippedDir(rel: string): boolean {
  return rel.split(/[\\/]/).slice(0, -1).some((s) => SKIP_DIRS.has(s));
}
