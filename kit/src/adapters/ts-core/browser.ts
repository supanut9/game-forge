// Browser bridge: exposes a HeadlessGame on window.__GAME__ so Playwright, the devpanel and agents can drive
// the running build with the same API as the headless adapter. Browser-only; no node imports.
import type { InputFrame } from "../../core/types.ts";
import type { TraceV1 } from "../../core/trace.ts";
import { handleRequest } from "../../protocol/index.ts";
import type { ProtocolRequest, ProtocolResponse } from "../../protocol/types.ts";
import type { HeadlessGame, InputSource } from "./index.ts";

export interface BridgeOptions {
  /** Canvas (or a getter, since engines often create it late) used by screenshot(). */
  canvas?: HTMLCanvasElement | (() => HTMLCanvasElement | null | undefined);
  /** Called after every step()/reset()/restore()/replay()/call() so the renderer can redraw. */
  onStep?: (game: HeadlessGame) => void;
  /** Extra members merged into window.__GAME__ (e.g. pause/resume from the game loop). */
  extra?: Record<string, unknown>;
  /** Global name (default "__GAME__"). */
  name?: string;
}

export interface GameBridge {
  ready: boolean;
  hello: HeadlessGame["hello"];
  reset(o: { seed: number; level?: string }): { frame: number; state: unknown };
  step(frames: number, input?: InputSource): { frame: number; events: unknown[] };
  getState: HeadlessGame["getState"];
  query: HeadlessGame["query"];
  call: HeadlessGame["call"];
  snapshot: HeadlessGame["snapshot"];
  restore(id: string): void;
  replay(trace: TraceV1, opts?: { until?: number }): { frame: number; events: unknown[]; state: unknown };
  events: HeadlessGame["events"];
  metrics: HeadlessGame["metrics"];
  ui: HeadlessGame["ui"];
  raw: HeadlessGame["raw"];
  /** PNG data URL of the canvas. WebGL canvases need preserveDrawingBuffer: true (or call right after a render). */
  screenshot(): string;
  /** Protocol entry point: { method, params } → { ok, result | error }. */
  request(req: ProtocolRequest): Promise<ProtocolResponse>;
  /** Input currently being fed by the bridge (for the live loop to merge with keyboard input). */
  input(): InputFrame;
  game: HeadlessGame;
  [k: string]: unknown;
}

export function exposeBridge(game: HeadlessGame, opts: BridgeOptions = {}): GameBridge {
  const redraw = () => opts.onStep?.(game);
  const after = <T>(v: T): T => {
    redraw();
    return v;
  };
  const getCanvas = (): HTMLCanvasElement | null | undefined =>
    typeof opts.canvas === "function" ? opts.canvas() : (opts.canvas ?? (typeof document !== "undefined" ? document.querySelector("canvas") : null));

  const bridge: GameBridge = {
    ready: false,
    game,
    hello: () => {
      const h = game.hello();
      return { ...h, capabilities: [...h.capabilities, "screenshot"] };
    },
    reset: (o) => after(game.reset(o)),
    step: (frames, input) => after(game.step(frames, input)),
    getState: () => game.getState(),
    query: (sel) => game.query(sel),
    call: (cmd, args) => after(game.call(cmd, args)),
    snapshot: (id) => game.snapshot(id),
    restore: (id) => after(game.restore(id)),
    replay: (trace, o) => after(game.replay(trace, o)),
    events: (since) => game.events(since),
    metrics: () => game.metrics(),
    ui: () => game.ui(),
    raw: (op, args) => game.raw(op, args),
    input: () => game.raw("input") as InputFrame,
    screenshot() {
      const c = getCanvas();
      if (!c) throw new Error("screenshot(): no canvas. Pass exposeBridge(game, { canvas }) or render into a <canvas> first.");
      return c.toDataURL("image/png");
    },
    request: (req) => handleRequest({ ...game, screenshot: () => bridge.screenshot() } as any, req).then((r) => {
      if (r.ok && req.method && ["reset", "step", "call", "restore", "replay"].includes(req.method)) redraw();
      return r;
    }),
    ...(opts.extra ?? {}),
  };
  const name = opts.name ?? "__GAME__";
  (globalThis as any)[name] = bridge;
  bridge.ready = true;
  return bridge;
}
