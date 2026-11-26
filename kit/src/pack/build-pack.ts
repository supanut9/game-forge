#!/usr/bin/env bun
// Copies the Game Forge pack (game rules, roles, skills, instructions, forge/, hook settings)
// from the template hub into kit/pack/ so the npm package can create and upgrade workspaces.
// Run from the template repo before publishing: `bun run build-pack` in kit/.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { findHub, kitRoot } from "./paths.ts";

const AWO_DIRS = ["rules", "agents", "skills", "instructions"];
const SKIP = new Set(["node_modules", "dist", "reports", ".forge-cache", "bun.lock"]);

export interface PackFile { path: string; sha256: string }

function walk(dir: string, root: string, out: string[]) {
  for (const e of readdirSync(dir)) {
    if (SKIP.has(e)) continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, root, out);
    else out.push(relative(root, p));
  }
}

/** Files in rules/ agents/ skills/ instructions/ that awo's own template did not create. */
function packAwoFiles(hub: string): string[] {
  const base = join(hub, ".workspace", "template-base");
  if (!existsSync(base)) throw new Error("missing .workspace/template-base — run `awo upgrade` once so awo regenerates it, then retry.");
  const files: string[] = [];
  for (const d of AWO_DIRS) {
    const dir = join(hub, d);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) {
      if (!f.endsWith(".md")) continue;
      if (existsSync(join(base, d, f))) continue; // awo-owned
      files.push(join(d, f));
    }
  }
  return files;
}

export function buildPack(hub: string, kit = kitRoot()): PackFile[] {
  const out = join(kit, "pack");
  rmSync(out, { recursive: true, force: true });
  const files = packAwoFiles(hub);
  const forge: string[] = [];
  walk(join(hub, "forge"), hub, forge);
  files.push(...forge);
  if (existsSync(join(hub, ".claude", "settings.json"))) files.push(join(".claude", "settings.json"));
  const list: PackFile[] = [];
  for (const f of files.sort()) {
    const to = join(out, f);
    mkdirSync(dirname(to), { recursive: true });
    cpSync(join(hub, f), to);
    list.push({ path: f, sha256: createHash("sha256").update(readFileSync(to)).digest("hex") });
  }
  const pkg = JSON.parse(readFileSync(join(kit, "package.json"), "utf8"));
  writeFileSync(join(out, "pack.json"), JSON.stringify({ format: "pack/v1", version: pkg.version, files: list }, null, 2) + "\n");
  return list;
}

if (import.meta.main) {
  const hub = findHub(process.cwd()) ?? findHub(join(kitRoot(), ".."));
  if (!hub) { console.error("build-pack: run inside the Game Forge template repo."); process.exit(1); }
  const list = buildPack(hub);
  console.log(`pack: ${list.length} files → ${relative(process.cwd(), join(kitRoot(), "pack"))}`);
}
