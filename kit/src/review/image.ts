/**
 * Minimal RGBA raster helpers for review sheets: PNG IO (pngjs), blits, rects,
 * alpha masks/bboxes, palette distance and a built-in 5x7 bitmap font.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { PNG } from "pngjs";

export interface Img {
  width: number;
  height: number;
  /** RGBA, row-major, 4 bytes per pixel. */
  data: Uint8Array;
}

export type RGBA = [number, number, number, number];
export interface BBox {
  x0: number;
  y0: number;
  /** inclusive */
  x1: number;
  /** inclusive */
  y1: number;
}

export function createImg(width: number, height: number, fill: RGBA = [0, 0, 0, 0]): Img {
  const data = new Uint8Array(width * height * 4);
  if (fill[0] || fill[1] || fill[2] || fill[3]) {
    for (let i = 0; i < data.length; i += 4) {
      data[i] = fill[0];
      data[i + 1] = fill[1];
      data[i + 2] = fill[2];
      data[i + 3] = fill[3];
    }
  }
  return { width, height, data };
}

export function readPng(path: string): Img {
  const png = PNG.sync.read(readFileSync(path));
  return { width: png.width, height: png.height, data: new Uint8Array(png.data.buffer, png.data.byteOffset, png.data.length) };
}

export function encodePng(img: Img): Buffer {
  const png = new PNG({ width: img.width, height: img.height });
  png.data = Buffer.from(img.data.buffer, img.data.byteOffset, img.data.length);
  return PNG.sync.write(png);
}

export function writePng(path: string, img: Img): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, encodePng(img));
}

export function hex(color: string): RGBA {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(color.trim());
  if (!m) throw new Error(`bad color "${color}"`);
  let h = m[1]!;
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) : 255;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), a];
}

export function getPx(img: Img, x: number, y: number): RGBA {
  const i = (y * img.width + x) * 4;
  return [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!, img.data[i + 3]!];
}

/** Source-over blend one pixel. */
export function blendPx(img: Img, x: number, y: number, c: RGBA, opacity = 1): void {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const a = (c[3] / 255) * opacity;
  if (a <= 0) return;
  const i = (y * img.width + x) * 4;
  const d = img.data;
  const da = d[i + 3]! / 255;
  const oa = a + da * (1 - a);
  if (oa <= 0) return;
  for (let k = 0; k < 3; k++) d[i + k] = Math.round((c[k]! * a + d[i + k]! * da * (1 - a)) / oa);
  d[i + 3] = Math.round(oa * 255);
}

export function fillRect(img: Img, x: number, y: number, w: number, h: number, c: RGBA): void {
  const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(img.width, Math.floor(x + w)), y1 = Math.min(img.height, Math.floor(y + h));
  for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) blendPx(img, xx, yy, c);
}

export function strokeRect(img: Img, x: number, y: number, w: number, h: number, c: RGBA): void {
  fillRect(img, x, y, w, 1, c);
  fillRect(img, x, y + h - 1, w, 1, c);
  fillRect(img, x, y, 1, h, c);
  fillRect(img, x + w - 1, y, 1, h, c);
}

export interface BlitOpts {
  scale?: number;
  /** multiply alpha */
  opacity?: number;
  /** replace RGB with this colour, keep alpha (silhouette / onion tint) */
  tint?: RGBA;
  /** 0..1 how much of the tint to mix in (default 1) */
  tintAmount?: number;
}

/** Nearest-neighbour scaled source-over blit of src at (dx, dy). */
export function blit(dst: Img, src: Img, dx: number, dy: number, o: BlitOpts = {}): void {
  const s = Math.max(1, Math.round(o.scale ?? 1));
  const op = o.opacity ?? 1;
  const ta = o.tintAmount ?? 1;
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      let c = getPx(src, x, y);
      if (c[3] === 0) continue;
      if (o.tint) {
        c = [
          Math.round(c[0] * (1 - ta) + o.tint[0] * ta),
          Math.round(c[1] * (1 - ta) + o.tint[1] * ta),
          Math.round(c[2] * (1 - ta) + o.tint[2] * ta),
          c[3],
        ];
      }
      for (let yy = 0; yy < s; yy++) for (let xx = 0; xx < s; xx++) blendPx(dst, dx + x * s + xx, dy + y * s + yy, c, op);
    }
  }
}

/** Crop a sub-rectangle (used to split strips into frames). */
export function crop(src: Img, x: number, y: number, w: number, h: number): Img {
  const out = createImg(w, h);
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const sx = x + xx, sy = y + yy;
      if (sx < 0 || sy < 0 || sx >= src.width || sy >= src.height) continue;
      const si = (sy * src.width + sx) * 4, di = (yy * w + xx) * 4;
      out.data[di] = src.data[si]!;
      out.data[di + 1] = src.data[si + 1]!;
      out.data[di + 2] = src.data[si + 2]!;
      out.data[di + 3] = src.data[si + 3]!;
    }
  }
  return out;
}

// ---------- alpha geometry ----------

export function alphaBBox(img: Img, threshold = 1): BBox | null {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.data[(y * img.width + x) * 4 + 3]! >= threshold) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

export function bboxH(b: BBox): number {
  return b.y1 - b.y0 + 1;
}
export function bboxW(b: BBox): number {
  return b.x1 - b.x0 + 1;
}

/** Bottom-centre of the alpha bbox, in pixel units (x may be .5). */
export function bottomCentre(b: BBox): { x: number; y: number } {
  return { x: (b.x0 + b.x1 + 1) / 2, y: b.y1 + 1 };
}

/**
 * Feet x: centre of the opaque pixels in the bottom `rows` rows of the bbox.
 * Steadier than the bbox centre when a weapon swings.
 */
export function feetX(img: Img, b: BBox, rows = 2, threshold = 128): number {
  let sum = 0, n = 0;
  for (let y = Math.max(b.y0, b.y1 - rows + 1); y <= b.y1; y++) {
    for (let x = b.x0; x <= b.x1; x++) {
      if (img.data[(y * img.width + x) * 4 + 3]! >= threshold) {
        sum += x + 0.5;
        n++;
      }
    }
  }
  return n ? sum / n : (b.x0 + b.x1 + 1) / 2;
}

/** Binary mask (1 = alpha >= threshold). */
export function alphaMask(img: Img, threshold = 128): Uint8Array {
  const m = new Uint8Array(img.width * img.height);
  for (let i = 0; i < m.length; i++) m[i] = img.data[i * 4 + 3]! >= threshold ? 1 : 0;
  return m;
}

export interface AlignedMasks {
  width: number;
  height: number;
  a: Uint8Array;
  b: Uint8Array;
  /** where `a`'s bbox bottom-centre landed in the shared canvas */
  originA: { x: number; y: number };
  originB: { x: number; y: number };
}

/**
 * Place both masks on a shared canvas with their alpha-bbox bottom-centres on the same point.
 * Returns null if either image is fully transparent.
 */
export function alignBottomCentre(a: Img, b: Img, threshold = 128): AlignedMasks | null {
  const ba = alphaBBox(a, threshold), bb = alphaBBox(b, threshold);
  if (!ba || !bb) return null;
  const ca = bottomCentre(ba), cb = bottomCentre(bb);
  const ax = Math.round(ca.x), bx = Math.round(cb.x);
  const left = Math.max(ax - ba.x0, bx - bb.x0);
  const right = Math.max(ba.x1 + 1 - ax, bb.x1 + 1 - bx);
  const up = Math.max(ca.y - ba.y0, cb.y - bb.y0);
  const width = left + right, height = up;
  const ma = new Uint8Array(width * height), mb = new Uint8Array(width * height);
  const put = (img: Img, box: BBox, anchorX: number, anchorY: number, out: Uint8Array) => {
    const offX = left - anchorX, offY = up - anchorY;
    for (let y = box.y0; y <= box.y1; y++) {
      for (let x = box.x0; x <= box.x1; x++) {
        if (img.data[(y * img.width + x) * 4 + 3]! >= threshold) out[(y + offY) * width + (x + offX)] = 1;
      }
    }
  };
  put(a, ba, ax, ca.y, ma);
  put(b, bb, bx, cb.y, mb);
  return { width, height, a: ma, b: mb, originA: { x: left, y: up }, originB: { x: left, y: up } };
}

export function iou(m: AlignedMasks): number {
  let inter = 0, uni = 0;
  for (let i = 0; i < m.a.length; i++) {
    const x = m.a[i]!, y = m.b[i]!;
    if (x && y) inter++;
    if (x || y) uni++;
  }
  return uni ? inter / uni : 1;
}

/** Mean absolute RGBA difference (0..1) between two equal-size images; transparent pixels count as black/0. */
export function meanAbsDiff(a: Img, b: Img): number {
  const w = Math.max(a.width, b.width), h = Math.max(a.height, b.height);
  let sum = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let k = 0; k < 4; k++) {
        const va = x < a.width && y < a.height ? premul(a, x, y, k) : 0;
        const vb = x < b.width && y < b.height ? premul(b, x, y, k) : 0;
        sum += Math.abs(va - vb);
      }
    }
  }
  return sum / (w * h * 4 * 255);
}
function premul(img: Img, x: number, y: number, k: number): number {
  const i = (y * img.width + x) * 4;
  return k === 3 ? img.data[i + 3]! : (img.data[i + k]! * img.data[i + 3]!) / 255;
}

// ---------- palette ----------

export interface PaletteReport {
  pixels: number;
  offPixels: number;
  offPct: number;
  offColors: number;
  slotsUsed: number;
  slots: number;
}

/** Every pixel with alpha >= threshold must be within `tol` (RGB euclidean, 0..441) of a slot colour. */
export function paletteReport(imgs: Img[], palette: RGBA[], tol = 24, threshold = 128): PaletteReport {
  const used = new Set<number>();
  const off = new Set<number>();
  let pixels = 0, offPixels = 0;
  const cache = new Map<number, number>();
  const t2 = tol * tol;
  for (const img of imgs) {
    for (let i = 0; i < img.data.length; i += 4) {
      if (img.data[i + 3]! < threshold) continue;
      pixels++;
      const key = (img.data[i]! << 16) | (img.data[i + 1]! << 8) | img.data[i + 2]!;
      let slot = cache.get(key);
      if (slot === undefined) {
        slot = -1;
        let best = Infinity;
        for (let s = 0; s < palette.length; s++) {
          const p = palette[s]!;
          const dr = img.data[i]! - p[0], dg = img.data[i + 1]! - p[1], db = img.data[i + 2]! - p[2];
          const d = dr * dr + dg * dg + db * db;
          if (d < best) {
            best = d;
            slot = s;
          }
        }
        if (best > t2) slot = -1;
        cache.set(key, slot);
      }
      if (slot < 0) {
        offPixels++;
        off.add(key);
      } else used.add(slot);
    }
  }
  return { pixels, offPixels, offPct: pixels ? (offPixels / pixels) * 100 : 0, offColors: off.size, slotsUsed: used.size, slots: palette.length };
}

// ---------- 5x7 bitmap font ----------

const G: Record<string, string> = {
  A: "01110 10001 10001 11111 10001 10001 10001",
  B: "11110 10001 10001 11110 10001 10001 11110",
  C: "01110 10001 10000 10000 10000 10001 01110",
  D: "11110 10001 10001 10001 10001 10001 11110",
  E: "11111 10000 10000 11110 10000 10000 11111",
  F: "11111 10000 10000 11110 10000 10000 10000",
  G: "01110 10001 10000 10111 10001 10001 01111",
  H: "10001 10001 10001 11111 10001 10001 10001",
  I: "01110 00100 00100 00100 00100 00100 01110",
  J: "00111 00010 00010 00010 00010 10010 01100",
  K: "10001 10010 10100 11000 10100 10010 10001",
  L: "10000 10000 10000 10000 10000 10000 11111",
  M: "10001 11011 10101 10101 10001 10001 10001",
  N: "10001 10001 11001 10101 10011 10001 10001",
  O: "01110 10001 10001 10001 10001 10001 01110",
  P: "11110 10001 10001 11110 10000 10000 10000",
  Q: "01110 10001 10001 10001 10101 10010 01101",
  R: "11110 10001 10001 11110 10100 10010 10001",
  S: "01111 10000 10000 01110 00001 00001 11110",
  T: "11111 00100 00100 00100 00100 00100 00100",
  U: "10001 10001 10001 10001 10001 10001 01110",
  V: "10001 10001 10001 10001 10001 01010 00100",
  W: "10001 10001 10001 10101 10101 10101 01010",
  X: "10001 10001 01010 00100 01010 10001 10001",
  Y: "10001 10001 01010 00100 00100 00100 00100",
  Z: "11111 00001 00010 00100 01000 10000 11111",
  "0": "01110 10001 10011 10101 11001 10001 01110",
  "1": "00100 01100 00100 00100 00100 00100 01110",
  "2": "01110 10001 00001 00010 00100 01000 11111",
  "3": "11111 00010 00100 00010 00001 10001 01110",
  "4": "00010 00110 01010 10010 11111 00010 00010",
  "5": "11111 10000 11110 00001 00001 10001 01110",
  "6": "00110 01000 10000 11110 10001 10001 01110",
  "7": "11111 00001 00010 00100 01000 01000 01000",
  "8": "01110 10001 10001 01110 10001 10001 01110",
  "9": "01110 10001 10001 01111 00001 00010 01100",
  " ": "00000 00000 00000 00000 00000 00000 00000",
  "-": "00000 00000 00000 11111 00000 00000 00000",
  _: "00000 00000 00000 00000 00000 00000 11111",
  ".": "00000 00000 00000 00000 00000 01100 01100",
  ",": "00000 00000 00000 00000 01100 00100 01000",
  ":": "00000 01100 01100 00000 01100 01100 00000",
  "/": "00001 00001 00010 00100 01000 10000 10000",
  "%": "11001 11001 00010 00100 01000 10011 10011",
  "#": "01010 01010 11111 01010 11111 01010 01010",
  "(": "00010 00100 01000 01000 01000 00100 00010",
  ")": "01000 00100 00010 00010 00010 00100 01000",
  "+": "00000 00100 00100 11111 00100 00100 00000",
  "=": "00000 00000 11111 00000 11111 00000 00000",
  "?": "01110 10001 00001 00010 00100 00000 00100",
  "!": "00100 00100 00100 00100 00100 00000 00100",
  "'": "00100 00100 01000 00000 00000 00000 00000",
  "<": "00010 00100 01000 10000 01000 00100 00010",
  ">": "01000 00100 00010 00001 00010 00100 01000",
};
const FONT = new Map<string, number[]>(
  Object.entries(G).map(([k, v]) => [k, v.split(" ").map((r) => parseInt(r, 2))]),
);

export const GLYPH_W = 5;
export const GLYPH_H = 7;

/** Width in pixels of `text` at `scale` (1px gap between glyphs). */
export function textWidth(text: string, scale = 1): number {
  return text.length ? (text.length * (GLYPH_W + 1) - 1) * scale : 0;
}

/** Draw upper-cased text; unknown glyphs render as "?". Returns the drawn width. */
export function drawText(img: Img, text: string, x: number, y: number, color: RGBA, scale = 1): number {
  const s = Math.max(1, Math.round(scale));
  let cx = x;
  for (const ch of text.toUpperCase()) {
    const rows = FONT.get(ch) ?? FONT.get("?")!;
    for (let r = 0; r < GLYPH_H; r++) {
      const bits = rows[r]!;
      for (let c = 0; c < GLYPH_W; c++) {
        if (bits & (1 << (GLYPH_W - 1 - c))) fillRect(img, cx + c * s, y + r * s, s, s, color);
      }
    }
    cx += (GLYPH_W + 1) * s;
  }
  return cx - x - s;
}

/** Fit text into maxW by truncating with "..". */
export function fitText(text: string, maxW: number, scale = 1): string {
  if (textWidth(text, scale) <= maxW) return text;
  let t = text;
  while (t.length > 1 && textWidth(t + "..", scale) > maxW) t = t.slice(0, -1);
  return t + "..";
}

// ---------- shared sheet look ----------

export const SHEET = {
  bg: hex("#8a8f98"),
  panel: hex("#9aa0aa"),
  grid: [255, 255, 255, 28] as RGBA,
  gridMajor: [255, 255, 255, 60] as RGBA,
  ground: hex("#3b4150"),
  label: hex("#141c2b"),
  labelLight: hex("#f2f4f8"),
  missing: hex("#c2372b"),
};

/** Pick an integer upscale so a source of `srcPx` becomes roughly `targetPx`. */
export function autoScale(srcPx: number, targetPx = 192, max = 12): number {
  if (srcPx <= 0) return 1;
  return Math.max(1, Math.min(max, Math.floor(targetPx / srcPx)));
}

/** Scale grid: a faint line every `step` source pixels, a stronger one every 4 steps, anchored at the ground line. */
export function drawScaleGrid(img: Img, x: number, y: number, w: number, h: number, groundY: number, step: number): void {
  if (step <= 0) return;
  let i = 0;
  for (let gy = groundY; gy >= y; gy -= step, i++) fillRect(img, x, gy, w, 1, i % 4 === 0 ? SHEET.gridMajor : SHEET.grid);
  const cx = x + Math.floor(w / 2);
  i = 0;
  for (let gx = cx; gx < x + w; gx += step, i++) fillRect(img, gx, y, 1, h, i % 4 === 0 ? SHEET.gridMajor : SHEET.grid);
  i = 1;
  for (let gx = cx - step; gx >= x; gx -= step, i++) fillRect(img, gx, y, 1, h, i % 4 === 0 ? SHEET.gridMajor : SHEET.grid);
}
