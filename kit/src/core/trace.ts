import type { InputFrame } from "./types.ts";

/** Assertion spec used by trace expectations and scenarios: a plain value means `eq`. */
export type AssertOp =
  | { eq?: unknown; ne?: unknown; gt?: number; gte?: number; lt?: number; lte?: number; approx?: { value: number; tol: number }; exists?: boolean }
  | string
  | number
  | boolean
  | null;

export interface TraceExpect {
  /** Frame the expectations apply to (defaults to trace.end). */
  frame?: number;
  /** stateHash(getState()) at the end of the replay — strongest determinism check. */
  hash?: string;
  /** Dotted-path assertions on the final state, e.g. { "player.x": { gte: 96 } }. */
  state?: Record<string, AssertOp>;
  /** Event counts over the whole replay, e.g. [{ type: "coin", count: { gte: 1 } }]. */
  events?: Array<{ type: string; count?: number | AssertOp }>;
}

/** trace/v1: sparse record of input changes. Each input is held until the next entry. */
export interface TraceV1 {
  format: "trace/v1";
  game: string;
  seed: number;
  level?: string | null;
  /** Total frames simulated when the trace was saved (kit extension; replay runs to here). */
  end?: number;
  frames: Array<{ f: number; input: InputFrame }>;
  /** Commands issued via call() and the frame they ran at (kit extension so replays stay exact). */
  calls?: Array<{ f: number; cmd: string; args?: unknown }>;
  expect?: TraceExpect;
}

export interface TraceRecorder {
  /** Start a fresh trace (called by reset). */
  begin(game: string, seed: number, level?: string): void;
  /** Record the input used at frame f; stored only when it differs from the previous input. */
  input(f: number, input: InputFrame): void;
  call(f: number, cmd: string, args?: unknown): void;
  /** Mark how many frames have been simulated. */
  end(frame: number): void;
  /** Replace the recorder contents with a trace saved earlier by toTrace() (used by restore). */
  load(t: TraceV1): void;
  toTrace(expect?: TraceExpect): TraceV1;
}

export function sameInput(a: InputFrame | undefined, b: InputFrame | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  // Strict: { right: false } and {} are different inputs, so replays feed games exactly what they saw.
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => a[k] === b[k]);
}

export function createRecorder(): TraceRecorder {
  let game = "";
  let seed = 0;
  let level: string | undefined;
  let endFrame = 0;
  let frames: Array<{ f: number; input: InputFrame }> = [];
  let calls: Array<{ f: number; cmd: string; args?: unknown }> = [];
  return {
    begin(g, s, l) {
      game = g;
      seed = s;
      level = l;
      endFrame = 0;
      frames = [];
      calls = [];
    },
    input(f, input) {
      // Before the first entry the held input is {} (nothing pressed).
      const last = frames[frames.length - 1]?.input ?? {};
      if (!sameInput(last, input)) {
        frames.push({ f, input: { ...input } });
      }
    },
    call(f, cmd, args) {
      calls.push(args === undefined ? { f, cmd } : { f, cmd, args: JSON.parse(JSON.stringify(args)) });
    },
    end(frame) {
      endFrame = frame;
    },
    load(t) {
      game = t.game;
      seed = t.seed;
      level = t.level ?? undefined;
      endFrame = t.end ?? 0;
      frames = t.frames.map((e) => ({ f: e.f, input: { ...e.input } }));
      calls = (t.calls ?? []).map((c) => ({ ...c }));
    },
    toTrace(expect) {
      const t: TraceV1 = { format: "trace/v1", game, seed, level: level ?? null, end: endFrame, frames: frames.map((e) => ({ f: e.f, input: { ...e.input } })) };
      if (calls.length) t.calls = calls.map((c) => ({ ...c }));
      if (expect) t.expect = expect;
      return t;
    },
  };
}

/** Validate a parsed trace; returns problems (empty = ok). */
export function validateTrace(t: unknown): string[] {
  const p: string[] = [];
  if (!t || typeof t !== "object") return ["trace must be a JSON object with format \"trace/v1\""];
  const o = t as Record<string, unknown>;
  if (o.format !== "trace/v1") p.push(`trace.format must be "trace/v1" (got ${JSON.stringify(o.format)})`);
  if (typeof o.game !== "string") p.push("trace.game must be the game id string");
  if (typeof o.seed !== "number") p.push("trace.seed must be a number");
  if (o.end !== undefined && (typeof o.end !== "number" || o.end < 0)) p.push("trace.end must be a non-negative frame count");
  if (!Array.isArray(o.frames)) p.push("trace.frames must be an array of { f, input }");
  else
    o.frames.forEach((e: any, i) => {
      if (!e || typeof e.f !== "number" || typeof e.input !== "object" || e.input === null) p.push(`trace.frames[${i}] must be { f: number, input: {...} }`);
      else if (i > 0 && e.f <= (o.frames as any[])[i - 1].f) p.push(`trace.frames[${i}].f (${e.f}) must be greater than the previous entry's f`);
    });
  if (o.calls !== undefined && !Array.isArray(o.calls)) p.push("trace.calls must be an array of { f, cmd, args }");
  return p;
}

/** Stable FNV-1a hash (hex) of a JSON-able value with sorted keys. */
export function stateHash(value: unknown): string {
  const s = stableStringify(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v,
  );
}
