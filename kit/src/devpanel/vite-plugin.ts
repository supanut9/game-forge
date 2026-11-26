// Vite plugin for the Game Forge dev panel (dev server only).
//   POST /__forge/save      { file: "data/feel.json", json: {...} }   → writes that file; only *.json under data/
//   POST /__forge/feedback  trace/v1 + { note, screenshot: dataURL, meta } → traces/feedback-<n>.json + reports/feedback/<n>.png
// Requests must be JSON and same-origin; paths outside data/ (.., absolute, symlinks out) are rejected.
// Typed structurally so the kit doesn't depend on vite.
import { existsSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";

export interface ForgeDevPanelOptions {
  /** Game root (default: Vite's root). */
  root?: string;
  /** Data folder relative to the root (default "data"). */
  dataDir?: string;
  /** Endpoint prefix (default "/__forge"). */
  endpoint?: string;
  /** Max request body in bytes (default 16 MB — screenshots are big). */
  maxBody?: number;
}

export class ForgeHttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Resolve a client-supplied path to an absolute *.json path inside <root>/<dataDir>, or throw 400/403. */
export function resolveDataPath(root: string, dataDir: string, file: unknown): string {
  if (typeof file !== "string" || !file.trim()) throw new ForgeHttpError(400, 'save needs "file", e.g. "data/feel.json"');
  if (file.includes("\0") || file.includes("\\") || isAbsolute(file) || file.split("/").includes(".."))
    throw new ForgeHttpError(403, `refused path "${file}": use a relative path inside ${dataDir}/ without ".."`);
  if (extname(file).toLowerCase() !== ".json") throw new ForgeHttpError(403, `refused path "${file}": only .json files can be saved`);
  const dataRoot = resolve(root, dataDir);
  const target = resolve(root, file);
  if (!target.startsWith(dataRoot + sep)) throw new ForgeHttpError(403, `refused path "${file}": only files inside ${dataDir}/ can be saved`);
  // Symlinks: the nearest existing ancestor must still be inside the real data folder.
  if (existsSync(dataRoot)) {
    const realData = realpathSync(dataRoot);
    let probe = dirname(target);
    while (!existsSync(probe) && probe.startsWith(dataRoot)) probe = dirname(probe);
    const realProbe = realpathSync(probe);
    if (realProbe !== realData && !realProbe.startsWith(realData + sep)) throw new ForgeHttpError(403, `refused path "${file}": it leaves ${dataDir}/ through a symlink`);
    if (existsSync(target)) {
      const realTarget = realpathSync(target);
      if (!realTarget.startsWith(realData + sep)) throw new ForgeHttpError(403, `refused path "${file}": it leaves ${dataDir}/ through a symlink`);
    }
  }
  return target;
}

/** POST /__forge/save */
export function handleSave(root: string, dataDir: string, body: unknown): { ok: true; file: string } {
  if (!isObj(body)) throw new ForgeHttpError(400, 'body must be { "file": "data/<name>.json", "json": {...} }');
  const target = resolveDataPath(root, dataDir, body.file);
  if (body.json === undefined) throw new ForgeHttpError(400, 'save needs "json" (the full file content)');
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, JSON.stringify(body.json, null, 2) + "\n");
  return { ok: true, file: relative(root, target).split(sep).join("/") };
}

/** Next free feedback number: one more than the highest traces/feedback-<n>.json. */
export function nextFeedbackNumber(root: string): number {
  const dir = join(root, "traces");
  if (!existsSync(dir)) return 1;
  let max = 0;
  for (const f of readdirSync(dir)) {
    const m = /^feedback-(\d+)\.json$/.exec(f);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max + 1;
}

const PNG_PREFIX = "data:image/png;base64,";

/** POST /__forge/feedback */
export function handleFeedback(root: string, body: unknown): { ok: true; n: number; trace: string; screenshot?: string } {
  if (!isObj(body) || body.format !== "trace/v1") throw new ForgeHttpError(400, 'feedback body must be a trace/v1 object (format: "trace/v1") with note, screenshot and meta');
  if (!Array.isArray(body.frames)) throw new ForgeHttpError(400, "feedback trace needs a frames array");
  const n = nextFeedbackNumber(root);
  const { screenshot, ...trace } = body;
  let shotPath: string | undefined;
  if (typeof screenshot === "string" && screenshot) {
    if (!screenshot.startsWith(PNG_PREFIX)) throw new ForgeHttpError(400, "screenshot must be a PNG data URL");
    const png = Buffer.from(screenshot.slice(PNG_PREFIX.length), "base64");
    if (png.length < 8 || png.readUInt32BE(0) !== 0x89504e47) throw new ForgeHttpError(400, "screenshot is not a PNG");
    shotPath = `reports/feedback/${n}.png`;
    mkdirSync(join(root, "reports", "feedback"), { recursive: true });
    writeFileSync(join(root, shotPath), png);
  }
  const tracePath = `traces/feedback-${n}.json`;
  mkdirSync(join(root, "traces"), { recursive: true });
  writeFileSync(join(root, tracePath), JSON.stringify({ ...trace, ...(shotPath ? { screenshot: shotPath } : {}) }, null, 2) + "\n");
  return { ok: true, n, trace: tracePath, ...(shotPath ? { screenshot: shotPath } : {}) };
}

function readBody(req: IncomingMessage, max: number): Promise<string> {
  return new Promise((ok, fail) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > max) {
        fail(new ForgeHttpError(413, `request body over ${max} bytes`));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => ok(Buffer.concat(chunks).toString("utf8")));
    req.on("error", fail);
  });
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(body));
}

type Next = (err?: unknown) => void;

/** Connect-style middleware; usable outside Vite too. */
export function forgeMiddleware(opts: Required<Pick<ForgeDevPanelOptions, "root" | "dataDir" | "endpoint" | "maxBody">>) {
  return async (req: IncomingMessage, res: ServerResponse, next: Next) => {
    const url = (req.url ?? "").split("?")[0]!;
    if (url !== `${opts.endpoint}/save` && url !== `${opts.endpoint}/feedback`) return next();
    try {
      if (req.method !== "POST") throw new ForgeHttpError(405, "use POST");
      if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) throw new ForgeHttpError(415, "content-type must be application/json");
      const origin = req.headers.origin;
      if (origin) {
        let host = "";
        try {
          host = new URL(origin).host;
        } catch {
          host = "";
        }
        if (host !== req.headers.host) throw new ForgeHttpError(403, "cross-origin requests are refused");
      }
      let body: unknown;
      try {
        body = JSON.parse(await readBody(req, opts.maxBody));
      } catch (e) {
        if (e instanceof ForgeHttpError) throw e;
        throw new ForgeHttpError(400, "body is not valid JSON");
      }
      const out = url.endsWith("/save") ? handleSave(opts.root, opts.dataDir, body) : handleFeedback(opts.root, body);
      send(res, 200, out);
    } catch (e) {
      const status = e instanceof ForgeHttpError ? e.status : 500;
      send(res, status, { ok: false, error: (e as Error).message });
    }
  };
}

interface DevServerLike {
  config: { root: string };
  middlewares: { use(fn: (req: IncomingMessage, res: ServerResponse, next: Next) => void): unknown };
}

export function forgeDevPanel(options: ForgeDevPanelOptions = {}) {
  return {
    name: "game-forge-devpanel",
    apply: "serve" as const,
    configureServer(server: DevServerLike) {
      server.middlewares.use(
        forgeMiddleware({
          root: resolve(options.root ?? server.config.root),
          dataDir: options.dataDir ?? "data",
          endpoint: options.endpoint ?? "/__forge",
          maxBody: options.maxBody ?? 16 * 1024 * 1024,
        }),
      );
    },
  };
}

export default forgeDevPanel;
