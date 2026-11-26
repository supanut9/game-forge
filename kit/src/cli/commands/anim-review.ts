import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { bool, num, parseArgs, str } from "../../review/args.ts";
import { printChecks, summarize } from "../../review/types.ts";
import { animReview } from "../../checks/anim-review.ts";

const USAGE = `forge anim-review <assetDir> --anim <name> [--anim-file anim.yaml] [--strip file.png --frames N]
                  [--card card.yaml] [--jitter-px N] [--drift-px N] [--seam-ratio N] [--palette-tol N] [--json]

Reads the animation spec from <assetDir>/anim.yaml and frames from review/anim/<name>/*.png
(or a horizontal strip <name>.png split by the frame count). Writes review/anim/<name>.strip.png,
<name>.onion.png and <name>.checks.json. Exit 1 if any check fails.`;

export async function run(args: string[], ctx: { cwd: string }): Promise<number> {
  let p;
  try {
    p = parseArgs(args, { anim: "string", "anim-file": "string", strip: "string", frames: "number", card: "string", "jitter-px": "number", "drift-px": "number", "seam-ratio": "number", "palette-tol": "number", json: "boolean", help: "boolean" });
  } catch (e) {
    console.error(`forge anim-review: ${(e as Error).message}\n\n${USAGE}`);
    return 1;
  }
  if (bool(p, "help")) {
    console.log(USAGE);
    return 0;
  }
  const dir = p.positional[0];
  const name = str(p, "anim");
  if (!dir || !name) {
    console.error(USAGE);
    return 1;
  }
  const assetDir = resolve(ctx.cwd, dir);
  if (!existsSync(assetDir)) {
    console.error(`forge anim-review: ${assetDir} does not exist`);
    return 1;
  }
  const rel = (k: string) => (str(p, k) ? resolve(ctx.cwd, str(p, k)!) : undefined);
  let res;
  try {
    res = animReview({
      assetDir,
      anim: name,
      animFile: rel("anim-file"),
      cardPath: rel("card"),
      strip: rel("strip"),
      frames: num(p, "frames"),
      jitterPx: num(p, "jitter-px"),
      driftPx: num(p, "drift-px"),
      seamRatio: num(p, "seam-ratio"),
      paletteTol: num(p, "palette-tol"),
    });
  } catch (e) {
    console.error(`forge anim-review: ${(e as Error).message}`);
    return 1;
  }
  const s = summarize(res.checks);
  if (bool(p, "json")) console.log(JSON.stringify(res, null, 2));
  else {
    console.log(`anim-review ${name}: ${res.frames} frames · ${s.pass} pass · ${s.fail} fail · ${s.needs_you} need you`);
    printChecks(res.checks);
    for (const o of res.outputs) console.log(`  wrote ${o.startsWith(ctx.cwd + "/") ? o.slice(ctx.cwd.length + 1) : o}`);
  }
  return s.fail ? 1 : 0;
}
