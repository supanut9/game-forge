// Visual regression: baselines/<name>.png vs fresh screenshots of the same view, pixel-diffed with pngjs.
// How to reach each view comes from baselines/visual.json: { "<name>": { seed, level?, frames?, input? } }
// (default { seed: 1, frames: 60 }). Baselines are human-approved; this check never writes them.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { PNG } from "pngjs";
import type { Page } from "playwright";
import type { GameConfig } from "../core/config.ts";
import type { InputFrame } from "../core/types.ts";
import { ensureDir, isSkip, withGamePage, type CheckStatus } from "./smoke.ts";

export interface ShotSpec {
  seed?: number;
  level?: string;
  frames?: number;
  input?: InputFrame;
}

export interface VisualItem {
  name: string;
  status: "pass" | "fail";
  diffPixels?: number;
  diffRatio?: number;
  fresh?: string;
  diff?: string;
  message?: string;
}

export interface VisualResult {
  status: CheckStatus;
  reason?: string;
  items: VisualItem[];
  errors: string[];
  durationMs: number;
}

export interface PngDiff {
  width: number;
  height: number;
  diffPixels: number;
  ratio: number;
  diff: PNG;
}

/**
 * Compare two PNG buffers. A pixel differs when any RGBA channel differs by more than `pixelTolerance` (0-255).
 * Returns { error } when sizes differ.
 */
export function diffPng(a: Buffer, b: Buffer, opts: { pixelTolerance?: number } = {}): PngDiff | { error: string } {
  const A = PNG.sync.read(a);
  const B = PNG.sync.read(b);
  if (A.width !== B.width || A.height !== B.height) return { error: `size differs: baseline ${A.width}x${A.height}, fresh ${B.width}x${B.height}` };
  const tol = opts.pixelTolerance ?? 32;
  const diff = new PNG({ width: A.width, height: A.height });
  let n = 0;
  for (let i = 0; i < A.data.length; i += 4) {
    let differs = false;
    for (let c = 0; c < 4; c++) if (Math.abs(A.data[i + c]! - B.data[i + c]!) > tol) differs = true;
    if (differs) {
      n++;
      diff.data[i] = 255;
      diff.data[i + 1] = 0;
      diff.data[i + 2] = 0;
      diff.data[i + 3] = 255;
    } else {
      // faded grayscale of the baseline for context
      const g = Math.round((A.data[i]! * 0.3 + A.data[i + 1]! * 0.59 + A.data[i + 2]! * 0.11) * 0.3 + 178);
      diff.data[i] = diff.data[i + 1] = diff.data[i + 2] = g;
      diff.data[i + 3] = 255;
    }
  }
  return { width: A.width, height: A.height, diffPixels: n, ratio: n / (A.width * A.height), diff };
}

/** Put the running game into a deterministic view (pause loop, reset, step) and capture the canvas as PNG. */
export async function captureShot(page: Page, spec: ShotSpec): Promise<Buffer> {
  await page.evaluate(
    (s) => {
      const g = (window as any).__GAME__;
      if (typeof g.pause === "function") g.pause();
      g.reset({ seed: s.seed ?? 1, ...(s.level ? { level: s.level } : {}) });
      g.step(s.frames ?? 60, s.input ?? {});
    },
    spec as Record<string, unknown>,
  );
  // let the renderer draw the new state
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  const canvas = page.locator("canvas").first();
  if ((await canvas.count()) > 0) return await canvas.screenshot();
  return await page.screenshot();
}

export function readShotSpecs(root: string): Record<string, ShotSpec> {
  const f = join(root, "baselines", "visual.json");
  if (!existsSync(f)) return {};
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch (e) {
    throw new Error(`${f} is not valid JSON: ${(e as Error).message}`);
  }
}

export async function runVisual(o: { root: string; config: GameConfig; threshold?: number; pixelTolerance?: number; url?: string; build?: boolean }): Promise<VisualResult> {
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  const dir = join(o.root, "baselines");
  const names = existsSync(dir) ? readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".png") && !f.endsWith("-diff.png")).sort() : [];
  if (names.length === 0) return { status: "skipped", reason: "skipped: no baselines/*.png yet (baselines need human approval; capture with `game shot <name>`)", items: [], errors: [], durationMs: ms() };
  let specs: Record<string, ShotSpec>;
  try {
    specs = readShotSpecs(o.root);
  } catch (e) {
    return { status: "fail", reason: (e as Error).message, items: [], errors: [], durationMs: ms() };
  }
  const threshold = o.threshold ?? 0.01;
  const outDir = resolve(o.root, "reports", "visual");
  try {
    const r = await withGamePage({ root: o.root, config: o.config, url: o.url, build: o.build }, async ({ page }) => {
      const items: VisualItem[] = [];
      for (const file of names) {
        const name = file.replace(/\.png$/i, "");
        const fresh = await captureShot(page, specs[name] ?? { seed: 1, frames: 60 });
        const freshFile = join(outDir, `${name}.png`);
        ensureDir(freshFile);
        writeFileSync(freshFile, fresh);
        const d = diffPng(readFileSync(join(dir, file)), fresh, { pixelTolerance: o.pixelTolerance });
        if ("error" in d) {
          items.push({ name, status: "fail", fresh: freshFile, message: `${name}: ${d.error}` });
          continue;
        }
        const diffFile = join(outDir, `${name}-diff.png`);
        writeFileSync(diffFile, PNG.sync.write(d.diff));
        const ok = d.ratio <= threshold;
        items.push({
          name,
          status: ok ? "pass" : "fail",
          diffPixels: d.diffPixels,
          diffRatio: d.ratio,
          fresh: freshFile,
          diff: diffFile,
          ...(ok ? {} : { message: `${name}: ${(d.ratio * 100).toFixed(2)}% pixels differ (threshold ${(threshold * 100).toFixed(2)}%); see ${relative(o.root, diffFile)}` }),
        });
      }
      return items;
    });
    if (isSkip(r)) return { status: "skipped", reason: r.skip, items: [], errors: [], durationMs: ms() };
    if ("error" in r) return { status: "fail", reason: r.error, items: [], errors: r.errors, durationMs: ms() };
    const failed = r.value.filter((i) => i.status === "fail");
    return {
      status: failed.length ? "fail" : "pass",
      ...(failed.length ? { reason: failed.map((f) => f.message).join("; ") } : {}),
      items: r.value,
      errors: r.errors,
      durationMs: ms(),
    };
  } catch (e) {
    return { status: "fail", reason: `visual crashed: ${(e as Error).message}`, items: [], errors: [], durationMs: ms() };
  }
}
