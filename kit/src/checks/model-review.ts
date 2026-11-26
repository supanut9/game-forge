/**
 * Model render-back review: compare per-view reference renders with build renders.
 * Writes compare.png, silhouette-diff.png and checks.json into <assetDir>/review/.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import YAML from "yaml";
import type { Check } from "../review/types.ts";
import {
  type Img,
  type RGBA,
  alignBottomCentre,
  alphaBBox,
  autoScale,
  bboxH,
  blit,
  bottomCentre,
  createImg,
  drawScaleGrid,
  drawText,
  fillRect,
  fitText,
  hex,
  iou,
  paletteReport,
  readPng,
  SHEET,
  textWidth,
  writePng,
} from "../review/image.ts";

export const DEFAULT_VIEWS = ["front", "three_quarter", "side", "back"];

export interface VisualSpec {
  ref?: string;
  height_px?: number;
  /** render-back pixels per game pixel (renders may be drawn bigger than 1x) */
  render_scale?: number;
  palette?: string;
  palette_tolerance?: number;
  /** max % of opaque pixels allowed off-palette */
  palette_max_off_pct?: number;
  silhouette_min_match?: number;
  budget?: { tris?: number; texture?: number; frames?: number };
  pivot?: string;
  facing?: string;
  views?: string[];
  must_read_as?: string;
  [k: string]: unknown;
}

export interface Card {
  id?: string;
  visual?: VisualSpec;
  animations?: unknown;
  [k: string]: unknown;
}

export function loadYaml<T = any>(path: string): T {
  return YAML.parse(readFileSync(path, "utf8")) as T;
}

/** card.yaml at the given path, else <assetDir>/card.yaml, else <assetDir>.yaml next to it. */
export function findCard(assetDir: string, cardPath?: string): string | null {
  if (cardPath) return existsSync(cardPath) ? cardPath : null;
  for (const p of [join(assetDir, "card.yaml"), join(assetDir, "card.yml"), assetDir.replace(/\/+$/, "") + ".yaml"]) {
    if (existsSync(p)) return p;
  }
  return null;
}

/**
 * Resolve a palette reference like "style/palette.json#hero": tries the path relative to the
 * asset dir and each parent (so design/style/… resolves from design/characters/x/).
 * Accepts any JSON shape; collects every "#rrggbb" string under the fragment key (or the whole file).
 */
export function resolvePalette(ref: string | undefined, fromDir: string): { colors: RGBA[]; file: string } | null {
  if (!ref) return null;
  const [rel, frag] = ref.split("#");
  if (!rel) return null;
  let file: string | null = null;
  if (isAbsolute(rel)) file = existsSync(rel) ? rel : null;
  else {
    let dir = resolve(fromDir);
    for (let i = 0; i < 8; i++) {
      const p = join(dir, rel);
      if (existsSync(p)) {
        file = p;
        break;
      }
      const up = dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  }
  if (!file) return null;
  let data: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (frag && data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    const slots = (d.slots ?? d.palettes ?? d.groups) as Record<string, unknown> | undefined;
    if (frag in d) data = d[frag];
    else if (slots && typeof slots === "object" && frag in slots) data = slots[frag];
  }
  const colors: RGBA[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string") {
      if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v.trim())) colors.push(hex(v));
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(data);
  return colors.length ? { colors, file } : null;
}

function tryRead(path: string): Img | null {
  return existsSync(path) ? readPng(path) : null;
}

export interface ModelReviewOptions {
  assetDir: string;
  refDir?: string;
  buildDir?: string;
  cardPath?: string;
  /** override render scale (build px per game px) */
  scale?: number;
  /** palette distance tolerance (RGB euclidean) */
  paletteTol?: number;
}

export interface ViewResult {
  view: string;
  ref: boolean;
  build: boolean;
  match?: number;
  refHeight?: number;
  buildHeight?: number;
}

export interface ModelReviewResult {
  checks: Check[];
  views: ViewResult[];
  outputs: string[];
}

export function modelReview(o: ModelReviewOptions): ModelReviewResult {
  const assetDir = resolve(o.assetDir);
  const reviewDir = join(assetDir, "review");
  const refDir = o.refDir ? resolve(o.refDir) : join(assetDir, "ref");
  const buildDir = o.buildDir ? resolve(o.buildDir) : join(reviewDir, "build");
  const cardFile = findCard(assetDir, o.cardPath);
  const card: Card = cardFile ? (loadYaml<Card>(cardFile) ?? {}) : {};
  const visual: VisualSpec = card.visual ?? {};
  const views = Array.isArray(visual.views) && visual.views.length ? visual.views.map(String) : DEFAULT_VIEWS;
  const scale = o.scale ?? visual.render_scale ?? 1;
  const minMatch = typeof visual.silhouette_min_match === "number" ? visual.silhouette_min_match : 0.85;

  const refs = views.map((v) => tryRead(join(refDir, `${v}.png`)));
  const builds = views.map((v) => tryRead(join(buildDir, `${v}.png`)));
  const checks: Check[] = [];
  const results: ViewResult[] = views.map((v, i) => ({ view: v, ref: !!refs[i], build: !!builds[i] }));

  if (!builds.some(Boolean)) {
    checks.push({ name: "Render-back", detail: `no build renders in ${rel(buildDir, assetDir)}/<view>.png (views: ${views.join(", ")})`, status: "fail" });
  }
  const missingRefs = views.filter((_, i) => !refs[i]);
  const missingBuilds = views.filter((_, i) => !builds[i]);
  if (missingBuilds.length && builds.some(Boolean)) {
    checks.push({ name: "Render-back views", detail: `missing build views: ${missingBuilds.join(", ")}`, status: "fail" });
  }
  if (missingRefs.length) {
    checks.push({ name: "Reference views", detail: `missing reference views: ${missingRefs.join(", ")} (in ${rel(refDir, assetDir)}/)`, status: refs.some(Boolean) ? "needs_you" : "fail" });
  }

  // ---- height ----
  const front = builds[0] ? 0 : builds.findIndex(Boolean);
  if (front >= 0) {
    const hs = views
      .map((v, i) => {
        const b = builds[i] && alphaBBox(builds[i]!, 128);
        if (b) results[i]!.buildHeight = bboxH(b);
        const rb = refs[i] && alphaBBox(refs[i]!, 128);
        if (rb) results[i]!.refHeight = bboxH(rb);
        return b ? { v, h: bboxH(b) } : null;
      })
      .filter((x): x is { v: string; h: number } => !!x);
    if (typeof visual.height_px === "number") {
      const want = visual.height_px * scale;
      const tol = Math.max(1, scale);
      const bad = hs.filter((x) => Math.abs(x.h - want) > tol);
      const fh = hs[0]!;
      checks.push({
        name: "Height",
        detail: bad.length
          ? `${bad.map((x) => `${x.v} ${x.h}px`).join(", ")} · card ${visual.height_px}px${scale !== 1 ? ` ×${scale} = ${want}px` : ""} ±${tol}px`
          : `${fh.v} ${fh.h}px · card ${visual.height_px}px${scale !== 1 ? ` ×${scale}` : ""} ±${tol}px`,
        status: bad.length ? "fail" : "pass",
      });
    } else {
      checks.push({ name: "Height", detail: `measured ${hs.map((x) => `${x.v} ${x.h}px`).join(", ")} · card has no visual.height_px`, status: "needs_you" });
    }
  }

  // ---- silhouette ----
  views.forEach((v, i) => {
    const r = refs[i], b = builds[i];
    if (!r || !b) return;
    const m = alignBottomCentre(r, b);
    if (!m) {
      checks.push({ name: `Silhouette match, ${v}`, detail: "one of the images is fully transparent", status: "fail" });
      return;
    }
    const s = iou(m);
    results[i]!.match = s;
    const rh = results[i]!.refHeight, bh = results[i]!.buildHeight;
    let hint = "";
    if (rh && bh && Math.abs(bh - rh) / rh >= 0.05) hint = ` · build ${Math.round((Math.abs(bh - rh) / rh) * 100)}% ${bh < rh ? "shorter" : "taller"} than ref`;
    checks.push({
      name: `Silhouette match, ${v}`,
      detail: `${s.toFixed(2)} · minimum ${minMatch.toFixed(2)}${hint}`,
      status: s >= minMatch ? "pass" : "fail",
    });
  });

  // ---- palette ----
  const pal = resolvePalette(visual.palette, cardFile ? dirname(cardFile) : assetDir);
  const presentBuilds = builds.filter((b): b is Img => !!b);
  if (pal && presentBuilds.length) {
    const tol = o.paletteTol ?? (typeof visual.palette_tolerance === "number" ? visual.palette_tolerance : 24);
    const maxOff = typeof visual.palette_max_off_pct === "number" ? visual.palette_max_off_pct : 1;
    const rep = paletteReport(presentBuilds, pal.colors, tol);
    checks.push({
      name: "Palette",
      detail: `${rep.slotsUsed} of ${rep.slots} slots used · ${rep.offColors} colors outside palette (${rep.offPct.toFixed(1)}% of pixels, max ${maxOff}%) · tolerance ${tol}`,
      status: rep.offPct <= maxOff ? "pass" : "fail",
    });
  } else if (visual.palette) {
    checks.push({ name: "Palette", detail: `palette "${visual.palette}" not found or has no #rrggbb colors`, status: "needs_you" });
  } else {
    checks.push({ name: "Palette", detail: "card has no visual.palette", status: "needs_you" });
  }

  // ---- pivot ----
  if (front >= 0) {
    const b = builds[front]!;
    const bb = alphaBBox(b, 128)!;
    const bc = bottomCentre(bb);
    let target = { x: b.width / 2, y: b.height };
    let against = "canvas bottom-centre";
    const r = refs[front];
    const rb = r && alphaBBox(r, 128);
    if (r && rb && r.width === b.width && r.height === b.height) {
      target = bottomCentre(rb);
      against = "reference";
    }
    const dx = bc.x - target.x, dy = bc.y - target.y;
    const tol = Math.max(1, scale);
    const pivotName = visual.pivot ?? "feet_center";
    if (against === "canvas bottom-centre") {
      // without a same-size reference only the x offset is meaningful (renders may have a ground margin)
      checks.push({
        name: "Pivot",
        detail: `${pivotName} · ${views[front]} bottom-centre x offset ${fmt(dx)}px from ${against}`,
        status: Math.abs(dx) <= tol ? "pass" : "fail",
      });
    } else {
      checks.push({
        name: "Pivot",
        detail: `${pivotName} · ${views[front]} bottom-centre offset (${fmt(dx)}, ${fmt(dy)})px vs ${against}`,
        status: Math.abs(dx) <= tol && Math.abs(dy) <= tol ? "pass" : "fail",
      });
    }
  }

  // ---- budget ----
  checks.push(budgetCheck(assetDir, buildDir, visual, card));

  // ---- readability ----
  const inGame = ["in-game.png", "in_game.png", "ingame.png"].map((f) => join(reviewDir, f)).find((p) => existsSync(p));
  const outputs: string[] = [];
  if (inGame) {
    checks.push({ name: "Readable at game size", detail: `${rel(inGame, assetDir)} at real zoom${visual.must_read_as ? ` · must read as "${visual.must_read_as}"` : ""}`, status: "needs_you" });
  } else {
    const note = join(reviewDir, "in-game.todo.md");
    mkdirSync(reviewDir, { recursive: true });
    writeFileSync(
      note,
      [
        "# In-game shot needed",
        "",
        "No `review/in-game.png` yet. Place the build in the target screenshot (design/style/target-shot.png)",
        "at real game zoom (1x), crop around it, and save it as `review/in-game.png`, then re-run `forge model-review`.",
        visual.must_read_as ? `\nIt must read as: "${visual.must_read_as}".` : "",
        "",
      ].join("\n"),
    );
    outputs.push(note);
    checks.push({ name: "Readable at game size", detail: "no review/in-game.png yet (placeholder note written) · judge at real zoom", status: "needs_you" });
  }

  // ---- sheets ----
  mkdirSync(reviewDir, { recursive: true });
  const compare = join(reviewDir, "compare.png");
  writePng(compare, compareSheet(views, refs, builds));
  outputs.push(compare);
  const diff = join(reviewDir, "silhouette-diff.png");
  writePng(diff, silhouetteSheet(views, refs, builds, results));
  outputs.push(diff);
  const checksFile = join(reviewDir, "checks.json");
  writeFileSync(checksFile, JSON.stringify(checks, null, 2) + "\n");
  outputs.push(checksFile);
  return { checks, views: results, outputs };
}

function budgetCheck(assetDir: string, buildDir: string, visual: VisualSpec, card: Card): Check {
  const budget = visual.budget ?? {};
  const parts: string[] = [];
  let fail = false, measured = false;
  const statsFile = join(buildDir, "stats.json");
  const stats = existsSync(statsFile) ? (JSON.parse(readFileSync(statsFile, "utf8")) as { tris?: number; textures?: { name?: string; w: number; h: number }[] }) : null;
  if (stats && typeof stats.tris === "number") {
    measured = true;
    const lim = budget.tris;
    parts.push(`${fmtK(stats.tris)} triangles${lim ? ` · limit ${fmtK(lim)}` : ""}`);
    if (lim && stats.tris > lim) fail = true;
  }
  const texDims: number[] = [];
  if (stats?.textures) for (const t of stats.textures) texDims.push(Math.max(t.w, t.h));
  const texDir = join(assetDir, "textures");
  if (existsSync(texDir)) {
    for (const f of readdirSync(texDir)) if (f.endsWith(".png")) {
      const t = readPng(join(texDir, f));
      texDims.push(Math.max(t.width, t.height));
    }
  }
  if (texDims.length) {
    measured = true;
    const mx = Math.max(...texDims);
    parts.push(`largest texture ${mx}px${budget.texture ? ` · limit ${budget.texture}px` : ""}`);
    if (budget.texture && mx > budget.texture) fail = true;
  }
  const animFile = join(assetDir, "anim.yaml");
  if (existsSync(animFile)) {
    const anim = loadYaml<{ animations?: { frames?: unknown }[] }>(animFile);
    const total = (anim?.animations ?? []).reduce((s, a) => s + frameCount(a?.frames), 0);
    if (total > 0) {
      measured = true;
      parts.push(`${total} frames${budget.frames ? ` · limit ${budget.frames}` : ""}`);
      if (budget.frames && total > budget.frames) fail = true;
    }
  } else if (Array.isArray(card.animations) && budget.frames) {
    parts.push(`${card.animations.length} animations listed (no anim.yaml yet)`);
  }
  if (!measured) return { name: "Budget", detail: "nothing to measure yet (no review/build/stats.json, textures/ or anim.yaml)", status: "needs_you" };
  return { name: "Budget", detail: parts.join(" · "), status: fail ? "fail" : "pass" };
}

export function frameCount(f: unknown): number {
  if (typeof f === "number") return f;
  if (Array.isArray(f)) return f.length;
  return 0;
}

function fmt(n: number): string {
  return (Math.round(n * 10) / 10).toString();
}
function fmtK(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}
function rel(p: string, base: string): string {
  return p.startsWith(base + "/") ? p.slice(base.length + 1) : p;
}

// ---------- sheets ----------

const LABEL_SCALE = 2;
const PAD = 12;

function labelW(views: string[]): number {
  return Math.max(0, ...views.map((v) => textWidth(v.replace(/_/g, " "), LABEL_SCALE))) + PAD * 2;
}

function cellGeometry(imgs: (Img | null)[], views: string[]) {
  const srcW = Math.max(16, ...imgs.map((i) => i?.width ?? 0));
  const srcH = Math.max(16, ...imgs.map((i) => i?.height ?? 0));
  const s = autoScale(Math.max(srcW, srcH), 200);
  return { s, cw: Math.max(srcW * s + PAD * 2, labelW(views)), ch: srcH * s + PAD * 2, srcW, srcH };
}

function drawMissing(img: Img, x: number, y: number, w: number, h: number) {
  const t = "MISSING";
  drawText(img, t, x + Math.floor((w - textWidth(t, LABEL_SCALE)) / 2), y + Math.floor(h / 2) - 7, SHEET.missing, LABEL_SCALE);
}

/** 2 rows (ref on top, build below) × N views on a fixed neutral background with a scale grid. */
export function compareSheet(views: string[], refs: (Img | null)[], builds: (Img | null)[]): Img {
  const { s, cw, ch } = cellGeometry([...refs, ...builds], views);
  const left = textWidth("BUILD", LABEL_SCALE) + PAD * 2;
  const top = 7 * LABEL_SCALE + PAD * 2;
  const out = createImg(left + cw * views.length, top + ch * 2, SHEET.bg);
  views.forEach((v, c) => {
    const x = left + c * cw;
    drawText(out, fitText(v.replace(/_/g, " "), cw - 8, LABEL_SCALE), x + PAD, PAD, SHEET.label, LABEL_SCALE);
  });
  [["REF", refs], ["BUILD", builds]].forEach(([label, row], r) => {
    const y = top + r * ch;
    drawText(out, label as string, PAD, y + Math.floor(ch / 2) - 7, SHEET.label, LABEL_SCALE);
    (row as (Img | null)[]).forEach((im, c) => {
      const x = left + c * cw;
      fillRect(out, x + 2, y + 2, cw - 4, ch - 4, SHEET.panel);
      const groundY = y + ch - PAD;
      drawScaleGrid(out, x + 2, y + 2, cw - 4, ch - 4, groundY, Math.max(4, 8 * s));
      fillRect(out, x + 2, groundY, cw - 4, 1, SHEET.ground);
      if (!im) return drawMissing(out, x, y, cw, ch);
      // canvas bottom-centre sits on the ground line at the cell centre (same rig for both rows)
      blit(out, im, x + Math.floor((cw - im.width * s) / 2), groundY - im.height * s, { scale: s });
    });
  });
  return out;
}

const OVERLAP: RGBA = [128, 128, 128, 255];
const REF_ONLY: RGBA = [43, 86, 224, 255];
const BUILD_ONLY: RGBA = [214, 48, 38, 255];

/** Per view: aligned alpha masks — overlap grey, ref-only blue, build-only red — with the match score. */
export function silhouetteSheet(views: string[], refs: (Img | null)[], builds: (Img | null)[], results: ViewResult[]): Img {
  const masks = views.map((_, i) => (refs[i] && builds[i] ? alignBottomCentre(refs[i]!, builds[i]!) : null));
  const srcW = Math.max(16, ...masks.map((m) => m?.width ?? 0));
  const srcH = Math.max(16, ...masks.map((m) => m?.height ?? 0));
  const s = autoScale(Math.max(srcW, srcH), 200);
  const cw = Math.max(srcW * s + PAD * 2, textWidth("MATCH 0.00", LABEL_SCALE) + PAD * 2, labelW(views));
  const ch = srcH * s + PAD * 2;
  const top = 7 * LABEL_SCALE + PAD * 2;
  const bottom = 7 * LABEL_SCALE + PAD * 2;
  const legend = 7 * LABEL_SCALE + PAD;
  const out = createImg(Math.max(cw * views.length, 360), top + ch + bottom + legend, [236, 238, 242, 255]);
  views.forEach((v, c) => {
    const x = c * cw;
    drawText(out, fitText(v.replace(/_/g, " "), cw - 8, LABEL_SCALE), x + PAD, PAD, SHEET.label, LABEL_SCALE);
    const m = masks[c];
    const groundY = top + ch - PAD;
    fillRect(out, x + 2, groundY, cw - 4, 1, SHEET.ground);
    if (!m) return drawMissing(out, x, top, cw, ch);
    const ox = x + Math.floor((cw - m.width * s) / 2), oy = groundY - m.height * s;
    for (let y = 0; y < m.height; y++) {
      for (let xx = 0; xx < m.width; xx++) {
        const a = m.a[y * m.width + xx], b = m.b[y * m.width + xx];
        const col = a && b ? OVERLAP : a ? REF_ONLY : b ? BUILD_ONLY : null;
        if (col) fillRect(out, ox + xx * s, oy + y * s, s, s, col);
      }
    }
    const score = results[c]?.match;
    if (score !== undefined) drawText(out, `MATCH ${score.toFixed(2)}`, x + PAD, top + ch + PAD, SHEET.label, LABEL_SCALE);
  });
  let lx = PAD;
  const ly = out.height - legend;
  for (const [t, col] of [["BOTH", OVERLAP], ["REF ONLY", REF_ONLY], ["BUILD ONLY", BUILD_ONLY]] as [string, RGBA][]) {
    fillRect(out, lx, ly, 7 * LABEL_SCALE, 7 * LABEL_SCALE, col);
    lx += 7 * LABEL_SCALE + 6;
    lx += drawText(out, t, lx, ly, SHEET.label, LABEL_SCALE) + 18;
  }
  return out;
}

// ---------- Blender render-back ----------

export interface BlenderRenderOptions {
  blend: string;
  outDir: string;
  views: string[];
  heightPx?: number;
  res?: number;
  facing?: string;
  flat?: boolean;
}

/**
 * Render the views with the bundled orthographic rig (kit/src/checks/blender/rig.py).
 * Requires `blender` on PATH. Writes <outDir>/<view>.png and <outDir>/stats.json.
 */
export function renderWithBlender(o: BlenderRenderOptions): { ok: boolean; message: string } {
  const exe = Bun.which("blender");
  if (!exe) return { ok: false, message: "blender is not on PATH" };
  const rig = join(import.meta.dir, "blender", "rig.py");
  const args = ["-b", o.blend, "--python", rig, "--", "--out", o.outDir, "--views", o.views.join(",")];
  if (o.heightPx) args.push("--height-px", String(o.heightPx));
  if (o.res) args.push("--res", String(o.res));
  if (o.facing) args.push("--facing", o.facing);
  if (o.flat) args.push("--flat");
  mkdirSync(o.outDir, { recursive: true });
  const r = spawnSync(exe, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  // Bun sets r.error on any non-zero exit; status is the source of truth.
  if (r.status === null) return { ok: false, message: `blender failed to start` };
  if (r.status !== 0) return { ok: false, message: `blender exited ${r.status}: ${(r.stderr || r.stdout || "").trim().split("\n").slice(-5).join("\n")}` };
  const missing = o.views.filter((v) => !existsSync(join(o.outDir, `${v}.png`)));
  if (missing.length) return { ok: false, message: `blender ran but did not write: ${missing.join(", ")}` };
  return { ok: true, message: `rendered ${o.views.length} views with blender` };
}
