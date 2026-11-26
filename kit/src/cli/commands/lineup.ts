import { existsSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { list, parseArgs, str } from "../../review/args.ts";
import { type Img, alphaBBox, autoScale, blit, crop, createImg, drawScaleGrid, drawText, fillRect, fitText, readPng, SHEET, textWidth, writePng } from "../../review/image.ts";

const USAGE = `forge lineup [--root design] [--groups characters,enemies] [--out design/lineup.png]
    the whole cast side by side at true scale on one ground line (review/build/front.png, else ref/front.png)`;

export interface LineupItem {
  name: string;
  img: Img;
  source: string;
}

export function collectLineup(root: string, groups: string[]): LineupItem[] {
  const items: LineupItem[] = [];
  for (const g of groups) {
    const gdir = join(root, g);
    if (!existsSync(gdir)) continue;
    for (const name of readdirSync(gdir).sort()) {
      const d = join(gdir, name);
      if (name.startsWith(".") || !statSync(d).isDirectory()) continue;
      const src = [join(d, "review", "build", "front.png"), join(d, "ref", "front.png")].find((p) => existsSync(p));
      if (!src) continue;
      const img = readPng(src);
      const b = alphaBBox(img, 1);
      if (!b) continue;
      items.push({ name, img: crop(img, b.x0, b.y0, b.x1 - b.x0 + 1, b.y1 - b.y0 + 1), source: src });
    }
  }
  return items;
}

/** One shared integer scale for everyone, bottoms on one ground line, names underneath. */
export function lineupSheet(items: LineupItem[]): Img {
  const maxH = Math.max(1, ...items.map((i) => i.img.height));
  const s = autoScale(maxH, 240);
  const gap = 24, pad = 16, labelH = 7 * 2 + 12;
  const colW = items.map((i) => Math.max(i.img.width * s, Math.min(textWidth(i.name, 2), 160)) + gap);
  const width = Math.max(240, pad * 2 + colW.reduce((a, b) => a + b, 0));
  const height = pad + maxH * s + 8 + labelH + pad;
  const out = createImg(width, height, SHEET.bg);
  const groundY = pad + maxH * s;
  drawScaleGrid(out, 0, 0, width, groundY + 1, groundY, Math.max(4, 8 * s));
  fillRect(out, 0, groundY, width, 2, SHEET.ground);
  let x = pad;
  items.forEach((it, i) => {
    const cw = colW[i]!;
    blit(out, it.img, x + Math.floor((cw - gap - it.img.width * s) / 2), groundY - it.img.height * s, { scale: s });
    const label = fitText(it.name, cw - 4, 2);
    drawText(out, label, x + Math.floor((cw - gap - textWidth(label, 2)) / 2), groundY + 10, SHEET.label, 2);
    x += cw;
  });
  return out;
}

export async function run(args: string[], ctx: { cwd: string }): Promise<number> {
  let p;
  try {
    p = parseArgs(args, { root: "string", groups: "list", out: "string", help: "boolean" });
  } catch (e) {
    console.error(`forge lineup: ${(e as Error).message}\n\n${USAGE}`);
    return 1;
  }
  if (p.flags.help) {
    console.log(USAGE);
    return 0;
  }
  const root = resolve(ctx.cwd, str(p, "root") ?? "design");
  const groups = list(p, "groups") ?? ["characters"];
  const items = collectLineup(root, groups);
  if (!items.length) {
    console.error(`forge lineup: no ${groups.map((g) => `${g}/*/review/build/front.png or ref/front.png`).join(", ")} under ${root}`);
    return 1;
  }
  const out = resolve(ctx.cwd, str(p, "out") ?? join(root, "lineup.png"));
  writePng(out, lineupSheet(items));
  console.log(`lineup: ${items.length} (${items.map((i) => `${i.name} ${i.img.height}px`).join(", ")}) → ${relative(ctx.cwd, out) || out}`);
  console.log("  true scale assumes every render-back uses the same rig scale (card visual.render_scale).");
  return 0;
}
