import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { bool, num, parseArgs, str } from "../../review/args.ts";
import { printChecks, summarize } from "../../review/types.ts";
import { DEFAULT_VIEWS, findCard, loadYaml, modelReview, renderWithBlender, type Card } from "../../checks/model-review.ts";

const USAGE = `forge model-review <assetDir> [--ref <dir>] [--build <dir>] [--card card.yaml] [--scale N]
                   [--palette-tol N] [--blend file.blend [--res N] [--flat]] [--json]

Compares ref/<view>.png with review/build/<view>.png (views from card.visual.views,
default ${DEFAULT_VIEWS.join(", ")}) and writes review/compare.png, review/silhouette-diff.png
and review/checks.json. With --blend, renders the build views first with the bundled
Blender rig (needs blender on PATH). Exit 1 if any check fails.`;

export async function run(args: string[], ctx: { cwd: string }): Promise<number> {
  let p;
  try {
    p = parseArgs(args, { ref: "string", build: "string", card: "string", scale: "number", "palette-tol": "number", blend: "string", res: "number", flat: "boolean", json: "boolean", help: "boolean" });
  } catch (e) {
    console.error(`forge model-review: ${(e as Error).message}\n\n${USAGE}`);
    return 1;
  }
  if (bool(p, "help")) {
    console.log(USAGE);
    return 0;
  }
  const dir = p.positional[0];
  if (!dir) {
    console.error(USAGE);
    return 1;
  }
  const assetDir = resolve(ctx.cwd, dir);
  if (!existsSync(assetDir)) {
    console.error(`forge model-review: ${assetDir} does not exist`);
    return 1;
  }
  const rel = (k: string) => (str(p, k) ? resolve(ctx.cwd, str(p, k)!) : undefined);
  const cardPath = rel("card");
  const buildDir = rel("build") ?? join(assetDir, "review", "build");

  const blend = rel("blend");
  if (blend) {
    const cardFile = findCard(assetDir, cardPath);
    const card: Card = cardFile ? (loadYaml<Card>(cardFile) ?? {}) : {};
    const views = card.visual?.views?.length ? card.visual.views.map(String) : DEFAULT_VIEWS;
    const r = renderWithBlender({
      blend,
      outDir: buildDir,
      views,
      heightPx: typeof card.visual?.height_px === "number" ? card.visual.height_px * (num(p, "scale") ?? card.visual.render_scale ?? 1) : undefined,
      res: num(p, "res"),
      facing: typeof card.visual?.facing === "string" ? card.visual.facing : undefined,
      flat: bool(p, "flat"),
    });
    if (!r.ok) {
      console.error(`forge model-review: ${r.message}`);
      return 1;
    }
    console.log(r.message);
  }

  let res;
  try {
    res = modelReview({ assetDir, refDir: rel("ref"), buildDir, cardPath, scale: num(p, "scale"), paletteTol: num(p, "palette-tol") });
  } catch (e) {
    console.error(`forge model-review: ${(e as Error).message}`);
    return 1;
  }
  const s = summarize(res.checks);
  if (bool(p, "json")) console.log(JSON.stringify(res, null, 2));
  else {
    console.log(`model-review ${dir}: ${s.pass} pass · ${s.fail} fail · ${s.needs_you} need you`);
    printChecks(res.checks);
    for (const o of res.outputs) console.log(`  wrote ${o.startsWith(ctx.cwd + "/") ? o.slice(ctx.cwd.length + 1) : o}`);
  }
  return s.fail ? 1 : 0;
}
