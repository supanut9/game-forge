// Browser smoke test + shared Playwright helpers (also used by visual.ts and `game shot`).
// Playwright is an optional peer: everything here degrades to { status: "skipped", reason } without it.
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import type { Browser, Page } from "playwright";
import type { GameConfig } from "../core/config.ts";
import { runShell } from "../adapters/ts-core/node.ts";

export type CheckStatus = "pass" | "fail" | "skipped";

export interface BrowserCheckResult {
  status: CheckStatus;
  reason?: string;
  errors: string[];
  screenshot?: string;
  durationMs: number;
  info?: Record<string, unknown>;
}

export interface GamePageContext {
  page: Page;
  url: string;
  /** console.error + pageerror messages collected so far. */
  errors: string[];
}

export type Skip = { skip: string };
export const isSkip = (v: unknown): v is Skip => !!v && typeof v === "object" && "skip" in v;

/** Launch headless chromium, or return a skip reason when playwright or the browser binary is missing. */
export async function launchChromium(): Promise<{ browser: Browser } | Skip> {
  let pw: typeof import("playwright");
  try {
    pw = await import("playwright");
  } catch {
    return { skip: "skipped: playwright not installed (bun add -d playwright@1.65.1 in the game to enable browser checks)" };
  }
  try {
    return { browser: await pw.chromium.launch({ headless: true }) };
  } catch (e) {
    const msg = (e as Error).message ?? String(e);
    if (/Executable doesn't exist|browserType\.launch|install/i.test(msg)) {
      return { skip: "skipped: chromium for playwright is not installed (run `bunx playwright install chromium` when disk allows)" };
    }
    throw e;
  }
}

const MIME: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript",
  mjs: "text/javascript",
  css: "text/css",
  json: "application/json",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  wav: "audio/wav",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wasm: "application/wasm",
  woff2: "font/woff2",
  glb: "model/gltf-binary",
  gltf: "model/gltf+json",
};

/** Serve a folder over HTTP on a free localhost port (Bun.serve). */
export function serveStatic(dir: string): { url: string; stop(): void } {
  const base = resolve(dir);
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(req) {
      let p = decodeURIComponent(new URL(req.url).pathname);
      if (p.endsWith("/")) p += "index.html";
      const file = resolve(base, `.${p}`);
      if (file !== base && !file.startsWith(base + sep)) return new Response("forbidden", { status: 403 });
      let target = file;
      if (existsSync(target) && statSync(target).isDirectory()) target = join(target, "index.html");
      if (!existsSync(target)) return new Response("not found", { status: 404 });
      const ext = target.split(".").pop()?.toLowerCase() ?? "";
      return new Response(Bun.file(target), { headers: { "content-type": MIME[ext] ?? "application/octet-stream" } });
    },
  });
  return { url: `http://127.0.0.1:${server.port}/`, stop: () => server.stop(true) };
}

/** Run config.build in the game root and return the dist folder, or an error string. */
export function buildGame(root: string, config: GameConfig): { dist: string } | { error: string } {
  if (config.build) {
    const r = runShell(config.build, root);
    if (!r.ok) {
      const tail = (r.stderr || r.stdout).trim().split("\n").slice(-15).join("\n");
      return { error: r.startError ? `build "${config.build}" could not start: ${r.startError}` : `build "${config.build}" exited ${r.status}:\n${tail}` };
    }
  }
  const distRel = config.web?.dist ?? "dist";
  const dist = resolve(root, distRel);
  if (!existsSync(join(dist, "index.html"))) {
    return {
      error: config.build
        ? `build "${config.build}" produced no ${distRel}/index.html. Fix: make it write the web build to ${distRel}/ (or set web.dist in game.config.json).`
        : `no ${distRel}/index.html and no "build" command in game.config.json. Fix: set "build" (e.g. "bun run build") or web.dist.`,
    };
  }
  return { dist };
}

/**
 * Build + serve the game (or use `url`), open it in headless chromium, wait for window.__GAME__.ready,
 * then run `fn`. Returns Skip when playwright/chromium is unavailable, or { error } on setup failure.
 */
export async function withGamePage<T>(
  o: { root: string; config: GameConfig; url?: string; build?: boolean; readyTimeoutMs?: number; viewport?: { width: number; height: number } },
  fn: (ctx: GamePageContext) => Promise<T>,
): Promise<{ value: T; errors: string[] } | Skip | { error: string; errors: string[] }> {
  const launched = await launchChromium();
  if (isSkip(launched)) return launched;
  const { browser } = launched;
  let server: { url: string; stop(): void } | undefined;
  const errors: string[] = [];
  try {
    let url = o.url;
    if (!url) {
      if (o.build !== false) {
        const b = buildGame(o.root, o.config);
        if ("error" in b) return { error: b.error, errors };
        server = serveStatic(b.dist);
      } else {
        server = serveStatic(resolve(o.root, o.config.web?.dist ?? "dist"));
      }
      url = server.url;
    }
    const page = await browser.newPage({ viewport: o.viewport ?? { width: 1280, height: 720 } });
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
    });
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    await page.goto(url, { waitUntil: "load", timeout: 30_000 });
    try {
      await page.waitForFunction(() => (window as any).__GAME__?.ready === true, null, { timeout: o.readyTimeoutMs ?? 15_000 });
    } catch {
      return {
        error: `window.__GAME__.ready never became true within ${((o.readyTimeoutMs ?? 15_000) / 1000).toFixed(0)}s at ${url}. Fix: call exposeBridge(game, { canvas }) from "@supanut9/game-forge-kit/browser" once the game boots.${errors.length ? ` Errors: ${errors.join(" | ")}` : ""}`,
        errors,
      };
    }
    const value = await fn({ page, url, errors });
    return { value, errors };
  } finally {
    server?.stop();
    await browser.close().catch(() => {});
  }
}

export function ensureDir(file: string) {
  mkdirSync(dirname(file), { recursive: true });
}

/** Decode a data:image/png;base64 URL and write it to a file. */
export function writeDataUrl(file: string, dataUrl: string) {
  const m = /^data:image\/png;base64,(.+)$/.exec(dataUrl);
  if (!m) throw new Error("expected a PNG data URL from __GAME__.screenshot()");
  ensureDir(file);
  writeFileSync(file, Buffer.from(m[1]!, "base64"));
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const BURST_KEYS = ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Space", "Enter", "KeyZ", "KeyX"];

/** Build, serve, boot, idle 2s, mash input bursts; fail on any console error / page error. */
export async function runSmoke(o: { root: string; config: GameConfig; idleMs?: number; url?: string; build?: boolean }): Promise<BrowserCheckResult> {
  const t0 = performance.now();
  const shot = resolve(o.root, "reports", "smoke.png");
  const ms = () => Math.round(performance.now() - t0);
  try {
    const r = await withGamePage({ root: o.root, config: o.config, url: o.url, build: o.build }, async ({ page }) => {
      // page.waitForTimeout is slow under Bun's pipe transport (up to 1s per call); sleep locally instead.
      await sleep(o.idleMs ?? 2000);
      const before = await page.evaluate(() => (window as any).__GAME__?.metrics?.().frame ?? null).catch(() => null);
      await page.mouse.click(10, 10).catch(() => {});
      for (let round = 0; round < 3; round++) {
        for (const k of BURST_KEYS) await page.keyboard.press(k, { delay: 60 });
      }
      await sleep(500);
      const after = await page.evaluate(() => (window as any).__GAME__?.metrics?.().frame ?? null).catch(() => null);
      ensureDir(shot);
      await page.screenshot({ path: shot });
      return { frameBefore: before, frameAfter: after };
    });
    if (isSkip(r)) return { status: "skipped", reason: r.skip, errors: [], durationMs: ms() };
    if ("error" in r) return { status: "fail", reason: r.error, errors: r.errors, durationMs: ms() };
    if (r.errors.length) return { status: "fail", reason: `${r.errors.length} browser error(s) during smoke`, errors: r.errors, screenshot: shot, durationMs: ms(), info: r.value };
    return { status: "pass", errors: [], screenshot: shot, durationMs: ms(), info: r.value };
  } catch (e) {
    return { status: "fail", reason: `smoke crashed: ${(e as Error).message}`, errors: [], durationMs: ms() };
  }
}
