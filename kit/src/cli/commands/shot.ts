import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fail, intFlag, jsonFlag, loadGame, parseArgs, reportsDir } from "../../adapters/ts-core/node.ts";
import { ensureDir, isSkip, withGamePage } from "../../checks/smoke.ts";
import { captureShot } from "../../checks/visual.ts";
import type { InputFrame } from "../../core/types.ts";

async function reachable(url: string): Promise<boolean> {
  try {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 800);
    const r = await fetch(url, { signal: ac.signal });
    clearTimeout(t);
    return r.ok;
  } catch {
    return false;
  }
}

/**
 * game shot [name] [--seed S] [--level L] [--frames N] [--input JSON] [--url URL] [--no-build]
 * Screenshot the game at a deterministic view → reports/shots/<name>.png. Uses the running dev server
 * (web.port) when it answers, else builds and serves dist/.
 */
export async function run(args: string[], ctx: { cwd: string }): Promise<number> {
  try {
    const a = parseArgs(args, { booleans: ["no-build", "json"], strings: ["seed", "level", "frames", "input", "url"] });
    const g = await loadGame(ctx.cwd);
    const seed = intFlag(a.flags, "seed", 1);
    const level = a.flags.level as string | undefined;
    const frames = intFlag(a.flags, "frames", 60);
    const name = a._[0] ?? `seed${seed}-${level ?? "default"}-f${frames}`;
    if (!/^[\w.-]+$/.test(name)) throw new Error(`shot name "${name}" may only use letters, digits, . _ -`);
    let url = a.flags.url as string | undefined;
    const dev = `http://localhost:${g.config.web.port}/`;
    if (!url && (await reachable(dev))) url = dev;
    const r = await withGamePage({ root: g.root, config: g.config, url, build: !a.flags["no-build"] }, ({ page }) =>
      captureShot(page, { seed, level, frames, input: jsonFlag<InputFrame>(a.flags, "input") }),
    );
    if (isSkip(r)) {
      console.log(`game shot: ${r.skip}`);
      return 0;
    }
    if ("error" in r) {
      console.error(`game shot: ${r.error}`);
      return 1;
    }
    const file = join(reportsDir(g.root, "shots"), `${name}.png`);
    ensureDir(file);
    writeFileSync(file, r.value);
    console.log(a.flags.json ? JSON.stringify({ file, seed, level: level ?? null, frames, source: url ?? "dist", errors: r.errors }) : `shot → ${file}${r.errors.length ? `\nbrowser errors:\n  ${r.errors.join("\n  ")}` : ""}`);
    return 0;
  } catch (e) {
    return fail("shot", e);
  }
}
