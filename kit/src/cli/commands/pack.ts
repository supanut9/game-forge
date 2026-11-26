import { findHub } from "../../pack/paths.ts";
import { buildPack } from "../../pack/build-pack.ts";
import { syncPack } from "../../pack/sync.ts";

const USAGE = "usage: forge pack sync [--dry-run] | forge pack build";

export async function run(args: string[], ctx: { cwd: string }): Promise<number> {
  const [sub, ...rest] = args;
  const hub = findHub(ctx.cwd);
  if (!hub) {
    console.error("forge pack: not inside a Game Forge workspace (no .workspace/manifest.json above this folder).");
    return 1;
  }
  try {
    if (sub === "build") {
      const list = buildPack(hub);
      console.log(`pack built: ${list.length} files in kit/pack`);
      return 0;
    }
    if (sub === "sync") {
      const dryRun = rest.includes("--dry-run");
      const results = syncPack(hub, { dryRun });
      const counts: Record<string, number> = {};
      for (const r of results) {
        counts[r.action] = (counts[r.action] ?? 0) + 1;
        if (r.action !== "same") console.log(`${r.action.padEnd(10)} ${r.path}`);
      }
      console.log(`\n${dryRun ? "would sync" : "synced"}: ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(", ") || "nothing"}`);
      if (counts.conflict) {
        console.log("Conflicts keep git-style markers (<<<<<<< yours / >>>>>>> pack). Resolve them, then run `forge spec-check --all`.");
        return 2;
      }
      return 0;
    }
  } catch (e) {
    console.error(`forge pack: ${(e as Error).message}`);
    return 1;
  }
  console.error(USAGE);
  return 1;
}
