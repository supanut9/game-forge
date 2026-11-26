import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { realpathLoose } from "./paths.ts";

let gitOk: boolean | undefined;

export function gitAvailable(): boolean {
  if (gitOk === undefined) {
    try {
      gitOk = spawnSync("git", ["--version"], { encoding: "utf8" }).status === 0;
    } catch {
      gitOk = false;
    }
  }
  return gitOk;
}

function git(cwd: string, args: string[]): { ok: boolean; out: string } {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { ok: r.status === 0, out: r.stdout ?? "" };
}

const topCache = new Map<string, string | null>();

/** The git work-tree root that holds `dir`, or null. */
export function repoTop(dir: string): string | null {
  if (!gitAvailable()) return null;
  if (topCache.has(dir)) return topCache.get(dir)!;
  if (!existsSync(dir)) return null;
  const r = git(dir, ["rev-parse", "--show-toplevel"]);
  const top = r.ok ? realpathLoose(r.out.trim()) : null;
  topCache.set(dir, top);
  return top;
}

/** Files changed vs HEAD (staged, unstaged, untracked) under `root`, as real absolute paths. Deleted files are left out. */
export function changedFiles(root: string): string[] {
  const top = repoTop(root);
  if (!top) return [];
  const r = git(root, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", "."]);
  if (!r.ok) return [];
  const tokens = r.out.split("\0");
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (t.length < 4) continue;
    const x = t[0]!;
    const y = t[1]!;
    const path = t.slice(3);
    if (x === "R" || x === "C") i++; // -z: the source path follows as its own token
    if (x === "D" || y === "D") continue;
    out.push(join(top, path));
  }
  return out;
}

/** The HEAD version of a file, or null if untracked / no commits / not a repo. */
export function headVersion(abs: string): { top: string; rel: string; text: string } | null {
  const top = repoTop(dirname(abs));
  if (!top) return null;
  const rel = relative(top, realpathLoose(abs)).split(sep).join("/");
  const r = git(top, ["show", `HEAD:${rel}`]);
  if (!r.ok) return null;
  return { top, rel, text: r.out };
}

/** Lines added to `file` vs HEAD (all lines when the file is new). */
export function addedLines(top: string, file: string): string[] {
  if (!existsSync(file)) return [];
  const rel = relative(top, realpathLoose(file)).split(sep).join("/");
  const tracked = git(top, ["cat-file", "-e", `HEAD:${rel}`]).ok;
  if (!tracked) return readFileSync(file, "utf8").split("\n");
  const r = git(top, ["diff", "--no-color", "--no-ext-diff", "-U0", "HEAD", "--", rel]);
  return r.out
    .split("\n")
    .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
    .map((l) => l.slice(1));
}
