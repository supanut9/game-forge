import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { kitRoot } from "./paths.ts";

export type SyncAction = "add" | "update" | "keep-yours" | "merged" | "conflict" | "same";
export interface SyncResult { path: string; action: SyncAction }

const read = (p: string) => (existsSync(p) ? readFileSync(p, "utf8") : null);

function write(p: string, text: string) {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
}

/** Three-way merge with git; returns merged text and whether conflicts remain. */
function merge3(yours: string, base: string, theirs: string): { text: string; conflict: boolean } {
  const tmp = join(tmpdir(), `forge-merge-${process.pid}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(tmp, { recursive: true });
  const [y, b, t] = ["yours", "base", "theirs"].map((n) => join(tmp, n));
  writeFileSync(y!, yours); writeFileSync(b!, base); writeFileSync(t!, theirs);
  const r = spawnSync("git", ["merge-file", "-p", "-L", "yours", "-L", "base", "-L", "pack", y!, b!, t!], { encoding: "utf8" });
  // Bun reports a non-zero exit as `error`, so trust status + stdout; only a missing git is fatal.
  if (r.status === null || r.status < 0 || !r.stdout) return { text: yours, conflict: true };
  return { text: r.stdout, conflict: r.status !== 0 };
}

/**
 * Bring the workspace's pack files up to the installed kit's pack.
 * Untouched files are replaced; files you edited are three-way merged against
 * .forge/pack-base (the pack as last synced), and conflicts keep git markers.
 */
export function syncPack(hub: string, opts: { dryRun?: boolean; packRoot?: string } = {}): SyncResult[] {
  const pack = opts.packRoot ?? join(kitRoot(), "pack");
  const manifestPath = join(pack, "pack.json");
  if (!existsSync(manifestPath)) throw new Error(`no pack found at ${pack}. In the template repo run "bun run build-pack" in kit/ first.`);
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { version: string; files: { path: string }[] };
  const baseRoot = join(hub, ".forge", "pack-base");
  const results: SyncResult[] = [];
  for (const { path } of manifest.files) {
    const theirs = readFileSync(join(pack, path), "utf8");
    const yours = read(join(hub, path));
    const base = read(join(baseRoot, path));
    let action: SyncAction;
    let next: string | null = null;
    if (yours === null) { action = "add"; next = theirs; }
    else if (yours === theirs) action = "same";
    else if (base === null || yours === base) { action = base === null ? "keep-yours" : "update"; next = base === null ? null : theirs; }
    else if (base === theirs) action = "keep-yours";
    else {
      const m = merge3(yours, base, theirs);
      action = m.conflict ? "conflict" : "merged";
      next = m.text;
    }
    results.push({ path, action });
    if (opts.dryRun) continue;
    if (next !== null) write(join(hub, path), next);
    write(join(baseRoot, path), theirs);
  }
  if (!opts.dryRun) {
    write(join(hub, ".forge", "pack.json"), JSON.stringify({ format: "pack-state/v1", packVersion: manifest.version, syncedAt: new Date().toISOString() }, null, 2) + "\n");
  }
  return results;
}
