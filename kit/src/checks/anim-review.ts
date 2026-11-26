/**
 * Animation review: frame strip, onion skin, and timing / size / foot-slide / loop-seam / palette checks.
 * Frames come from <assetDir>/review/anim/<name>/*.png (natural sort) or a horizontal strip
 * <assetDir>/review/anim/<name>.png | <assetDir>/<name>.png split by the spec's frame count.
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Check } from "../review/types.ts";
import {
  type Img,
  type RGBA,
  alphaBBox,
  autoScale,
  bboxH,
  blit,
  createImg,
  crop,
  drawText,
  feetX,
  fillRect,
  meanAbsDiff,
  paletteReport,
  readPng,
  SHEET,
  textWidth,
  writePng,
} from "../review/image.ts";
import { type Card, findCard, frameCount, loadYaml, resolvePalette } from "./model-review.ts";

export interface AnimSpec {
  name: string;
  frames?: number | unknown[];
  fps?: number;
  loop?: boolean;
  hit_frame?: number;
  /** stays on the spot (idle, run cycle in place). Default: true for loops. */
  in_place?: boolean;
  [k: string]: unknown;
}

export interface AnimFile {
  format?: string;
  animations?: AnimSpec[];
}

export interface AnimReviewOptions {
  assetDir: string;
  anim: string;
  animFile?: string;
  cardPath?: string;
  /** explicit strip file (overrides lookup) */
  strip?: string;
  /** frame count for a strip when the spec has none */
  frames?: number;
  /** bbox height jitter tolerance in px (default max(2, 8% of median)) */
  jitterPx?: number;
  /** feet drift tolerance in px (default 2) */
  driftPx?: number;
  /** loop seam ratio vs median consecutive diff (default 2) */
  seamRatio?: number;
  paletteTol?: number;
}

export interface AnimReviewResult {
  checks: Check[];
  frames: number;
  outputs: string[];
  metrics: { heights: number[]; feet: number[]; diffs: number[]; seam?: number };
}

const naturalCmp = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

export function loadFrames(assetDir: string, name: string, specFrames: number, stripPath?: string, framesOverride?: number): { frames: Img[]; source: string } {
  const dir = join(assetDir, "review", "anim", name);
  if (!stripPath && existsSync(dir)) {
    const files = readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".png")).sort(naturalCmp);
    if (files.length) return { frames: files.map((f) => readPng(join(dir, f))), source: `review/anim/${name}/ (${files.length} files)` };
  }
  const strip = stripPath ?? [join(assetDir, "review", "anim", `${name}.png`), join(assetDir, `${name}.png`)].find((p) => existsSync(p));
  if (!strip || !existsSync(strip)) throw new Error(`no frames for "${name}": expected review/anim/${name}/*.png or a strip ${name}.png`);
  const n = framesOverride ?? specFrames;
  if (!n || n < 1) throw new Error(`strip ${strip} needs a frame count (anim.yaml frames or --frames)`);
  const img = readPng(strip);
  if (img.width % n !== 0) throw new Error(`strip width ${img.width} is not divisible by ${n} frames`);
  const w = img.width / n;
  return { frames: Array.from({ length: n }, (_, i) => crop(img, i * w, 0, w, img.height)), source: `${strip.startsWith(assetDir + "/") ? strip.slice(assetDir.length + 1) : strip} (strip ÷ ${n})` };
}

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function animReview(o: AnimReviewOptions): AnimReviewResult {
  const assetDir = resolve(o.assetDir);
  const animFile = o.animFile ? resolve(o.animFile) : join(assetDir, "anim.yaml");
  const spec: AnimFile = existsSync(animFile) ? (loadYaml<AnimFile>(animFile) ?? {}) : {};
  const a = (spec.animations ?? []).find((x) => x && x.name === o.anim);
  const checks: Check[] = [];
  if (!a) {
    checks.push({
      name: "Spec",
      detail: existsSync(animFile) ? `animation "${o.anim}" is not in ${animFile.slice(assetDir.length + 1) || animFile}` : `no anim.yaml at ${animFile}`,
      status: "fail",
    });
  }
  const wantFrames = frameCount(a?.frames);
  const { frames, source } = loadFrames(assetDir, o.anim, wantFrames, o.strip ? resolve(o.strip) : undefined, o.frames);
  const n = frames.length;
  const fps = typeof a?.fps === "number" && a.fps > 0 ? a.fps : undefined;
  const loop = a?.loop === true;
  const inPlace = typeof a?.in_place === "boolean" ? a.in_place : loop;

  // ---- frame count + timing ----
  if (a) {
    checks.push({
      name: "Frame count",
      detail: `${n} frames from ${source} · spec ${wantFrames || "?"}`,
      status: wantFrames ? (n === wantFrames ? "pass" : "fail") : "needs_you",
    });
    checks.push({
      name: "Timing",
      detail: fps ? `${fps} fps · ${n} frames = ${((n / fps) * 1000).toFixed(0)} ms${loop ? " loop" : " one-shot"}` : "spec has no fps",
      status: fps ? "pass" : "fail",
    });
  }

  // ---- size steadiness ----
  const boxes = frames.map((f) => alphaBBox(f, 128));
  const empty = boxes.map((b, i) => (b ? -1 : i)).filter((i) => i >= 0);
  if (empty.length) checks.push({ name: "Empty frames", detail: `frames ${empty.map((i) => i + 1).join(", ")} are fully transparent`, status: "fail" });
  const heights = boxes.map((b) => (b ? bboxH(b) : 0));
  const hs = heights.filter((h) => h > 0);
  const med = median(hs);
  const jitTol = o.jitterPx ?? Math.max(2, Math.round(med * 0.08));
  const jit = hs.length ? Math.max(...hs) - Math.min(...hs) : 0;
  checks.push({
    name: "Size steady",
    detail: `bbox height ${hs.length ? `${Math.min(...hs)}–${Math.max(...hs)}px` : "n/a"} (jitter ${jit}px, tolerance ${jitTol}px)`,
    status: jit <= jitTol ? "pass" : loop ? "fail" : "needs_you",
  });

  // ---- feet drift ----
  const feet = frames.map((f, i) => (boxes[i] ? feetX(f, boxes[i]!) : NaN));
  const fv = feet.filter((x) => Number.isFinite(x));
  const drift = fv.length ? Math.max(...fv) - Math.min(...fv) : 0;
  const driftTol = o.driftPx ?? 2;
  const grounds = boxes.filter(Boolean).map((b) => b!.y1);
  const groundDrift = grounds.length ? Math.max(...grounds) - Math.min(...grounds) : 0;
  if (inPlace) {
    checks.push({
      name: "Feet don't slide",
      detail: `feet x drift ${drift.toFixed(1)}px (tolerance ${driftTol}px) · ground row drift ${groundDrift}px`,
      status: drift <= driftTol ? "pass" : "fail",
    });
  } else {
    checks.push({ name: "Feet don't slide", detail: `moving animation · feet x travel ${drift.toFixed(1)}px (not checked; set in_place: true to check)`, status: "pass" });
  }

  // ---- loop seam ----
  const diffs: number[] = [];
  for (let i = 0; i + 1 < n; i++) diffs.push(meanAbsDiff(frames[i]!, frames[i + 1]!));
  let seam: number | undefined;
  const ratio = o.seamRatio ?? 2;
  if (loop && n >= 2) {
    seam = meanAbsDiff(frames[n - 1]!, frames[0]!);
    const typical = median(diffs);
    const bad = typical > 0 ? seam > typical * ratio : seam > 0.001;
    checks.push({
      name: "Loop seam",
      detail: `last→first diff ${seam.toFixed(4)} · median step ${typical.toFixed(4)} (fail above ×${ratio})`,
      status: bad ? "fail" : "pass",
    });
  } else if (a) {
    checks.push({ name: "Loop seam", detail: loop ? "single frame" : "one-shot (no seam)", status: "pass" });
  }

  // ---- hit frame ----
  if (typeof a?.hit_frame === "number") {
    const ok = a.hit_frame >= 1 && a.hit_frame <= n;
    checks.push({
      name: "Hit frame",
      detail: ok ? `frame ${a.hit_frame} of ${n}${fps ? ` (${(((a.hit_frame - 1) / fps) * 1000).toFixed(0)} ms)` : ""} · confirm it matches the gameplay event` : `hit_frame ${a.hit_frame} is outside 1..${n}`,
      status: ok ? "needs_you" : "fail",
    });
  }

  // ---- palette ----
  const cardFile = findCard(assetDir, o.cardPath);
  const card: Card = cardFile ? (loadYaml<Card>(cardFile) ?? {}) : {};
  const pal = resolvePalette(card.visual?.palette, cardFile ? dirname(cardFile) : assetDir);
  if (pal) {
    const tol = o.paletteTol ?? (typeof card.visual?.palette_tolerance === "number" ? card.visual.palette_tolerance : 24);
    const maxOff = typeof card.visual?.palette_max_off_pct === "number" ? card.visual.palette_max_off_pct : 1;
    const per = frames.map((f) => paletteReport([f], pal.colors, tol));
    const worst = per.reduce((w, r, i) => (r.offPct > per[w]!.offPct ? i : w), 0);
    checks.push({
      name: "Palette per frame",
      detail: `worst frame ${worst + 1}: ${per[worst]!.offPct.toFixed(1)}% off-palette (${per[worst]!.offColors} colors), max ${maxOff}%`,
      status: per[worst]!.offPct <= maxOff ? "pass" : "fail",
    });
  } else {
    checks.push({ name: "Palette per frame", detail: card.visual?.palette ? `palette "${card.visual.palette}" not found` : "card has no visual.palette", status: "needs_you" });
  }

  // ---- outputs ----
  const outDir = join(assetDir, "review", "anim");
  mkdirSync(outDir, { recursive: true });
  const stripOut = join(outDir, `${o.anim}.strip.png`);
  const onionOut = join(outDir, `${o.anim}.onion.png`);
  const checksOut = join(outDir, `${o.anim}.checks.json`);
  writePng(stripOut, stripSheet(frames));
  writePng(onionOut, onionSheet(frames));
  const named = checks.map((c) => ({ ...c, name: `${o.anim}: ${c.name}` }));
  writeFileSync(checksOut, JSON.stringify(named, null, 2) + "\n");
  return { checks, frames: n, outputs: [stripOut, onionOut, checksOut], metrics: { heights, feet, diffs, seam } };
}

/**
 * Frames side by side in equal cells (no outer margin), so the desk can slice the strip evenly
 * into `frames` columns for playback. Frame numbers are drawn inside each cell.
 */
export function stripSheet(frames: Img[]): Img {
  const fw = Math.max(...frames.map((f) => f.width)), fh = Math.max(...frames.map((f) => f.height));
  const s = autoScale(Math.max(fw, fh), 160);
  const label = 7 * 2 + 8;
  const cw = fw * s + 16, ch = fh * s + label + 12;
  const out = createImg(cw * frames.length, ch, SHEET.bg);
  frames.forEach((f, i) => {
    const x = i * cw;
    fillRect(out, x + 1, 1, cw - 2, ch - 2, SHEET.panel);
    drawText(out, String(i + 1), x + 6, 5, SHEET.label, 2);
    const groundY = ch - 6;
    fillRect(out, x + 1, groundY, cw - 2, 1, SHEET.ground);
    blit(out, f, x + Math.floor((cw - f.width * s) / 2), groundY - f.height * s, { scale: s });
  });
  return out;
}

/** Every frame on one canvas, tinted from blue (first) to red (last) at low opacity. */
export function onionSheet(frames: Img[]): Img {
  const fw = Math.max(...frames.map((f) => f.width)), fh = Math.max(...frames.map((f) => f.height));
  const s = autoScale(Math.max(fw, fh), 320);
  const pad = 12;
  const legendH = 7 * 2 + pad;
  const out = createImg(Math.max(fw * s + pad * 2, textWidth("FIRST  LAST", 2) + pad * 2 + 40), fh * s + pad * 2 + legendH, SHEET.bg);
  const groundY = pad + fh * s;
  fillRect(out, 0, groundY, out.width, 1, SHEET.ground);
  const n = frames.length;
  const tintAt = (i: number): RGBA => {
    const t = n > 1 ? i / (n - 1) : 0;
    return [Math.round(40 + 200 * t), Math.round(90 - 40 * t), Math.round(230 - 190 * t), 255];
  };
  frames.forEach((f, i) => {
    blit(out, f, Math.floor((out.width - f.width * s) / 2), groundY - f.height * s, { scale: s, tint: tintAt(i), tintAmount: 0.65, opacity: Math.max(0.2, Math.min(0.5, 1.6 / n)) });
  });
  const ly = out.height - legendH + 4;
  fillRect(out, pad, ly, 14, 14, tintAt(0));
  const w = drawText(out, "FIRST", pad + 20, ly, SHEET.label, 2);
  fillRect(out, pad + 20 + w + 16, ly, 14, 14, tintAt(n - 1));
  drawText(out, "LAST", pad + 20 + w + 36, ly, SHEET.label, 2);
  return out;
}
