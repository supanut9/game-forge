// ts-core headless adapter: runs a GameDefinition deterministically with a fixed dt. Browser-safe (no node imports).
import type { Ctx, Entity, GameData, GameDefinition, GameEvent, InputFrame, Selector, UiNode } from "../../core/types.ts";
import { createRng, type SeededRng } from "../../core/rng.ts";
import { createRecorder, validateTrace, type TraceExpect, type TraceRecorder, type TraceV1 } from "../../core/trace.ts";
import { setPath } from "../../core/path.ts";
import { ProtocolError } from "../../protocol/errors.ts";
import { PROTOCOL_VERSION, type GameControl, type HelloResult, type Metrics, type ReplayResult, type StepResult } from "../../protocol/types.ts";

export const KIT_VERSION = "1.0.0";

export interface HeadlessOptions {
  data?: GameData;
  /** Seed for the automatic first reset (default 1). */
  seed?: number;
  level?: string;
  /** Max events kept in the log (oldest dropped first). Default 10000. */
  maxEvents?: number;
}

export type InputSource = InputFrame | ((frame: number) => InputFrame);

export interface HeadlessGame<S = any> extends GameControl {
  readonly def: GameDefinition<S>;
  readonly data: GameData;
  /** Live state reference for renderers. Never mutate it from outside the game's step/commands. */
  readonly state: S;
  readonly frame: number;
  readonly seed: number;
  readonly level: string | undefined;
  readonly rng: SeededRng;
  /** Sparse trace of input changes and calls since the last reset. */
  readonly recorder: TraceRecorder;
  hello(): HelloResult;
  reset(o: { seed: number; level?: string }): { frame: number; state: S };
  /** Step `frames` fixed ticks. Input is held until changed: omit it to keep the previous input. */
  step(frames: number, input?: InputSource): StepResult;
  getState(): S;
  query(sel?: Selector): Entity[];
  call(cmd: string, args?: unknown): unknown;
  snapshot(id?: string): string;
  restore(id: string): void;
  replay(trace: TraceV1, opts?: { until?: number }): ReplayResult;
  events(sinceFrame?: number): GameEvent[];
  metrics(): Metrics;
  ui(): UiNode[];
  raw(op: string, args?: unknown): unknown;
  /** def.done?.(state) ?? false */
  isDone(): boolean;
  /** Convenience: recorder.toTrace(expect). */
  trace(expect?: TraceExpect): TraceV1;
}

interface Snap<S> {
  state: S;
  rng: number;
  frame: number;
  input: InputFrame;
  eventsAbs: number;
  trace: TraceV1;
}

const json = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/** Check that a module export looks like a GameDefinition; returns problems (empty = ok). */
export function validateDefinition(def: unknown): string[] {
  const p: string[] = [];
  if (!def || typeof def !== "object") return ["entry module must default-export a GameDefinition object ({ id, fixedDt, init, step, … })"];
  const d = def as Record<string, unknown>;
  if (typeof d.id !== "string" || !d.id) p.push('GameDefinition.id must be a non-empty string (e.g. "my-game")');
  if (typeof d.fixedDt !== "number" || !(d.fixedDt > 0)) p.push("GameDefinition.fixedDt must be a positive number of seconds (e.g. 1/60)");
  if (typeof d.init !== "function") p.push("GameDefinition.init({ seed, level, data }) must be a function returning the initial state");
  if (typeof d.step !== "function") p.push("GameDefinition.step(state, input, ctx) must be a function");
  for (const k of ["entities", "bot", "metrics", "done", "ui"]) if (d[k] !== undefined && typeof d[k] !== "function") p.push(`GameDefinition.${k} must be a function when present`);
  if (d.levels !== undefined && (!Array.isArray(d.levels) || d.levels.some((l) => typeof l !== "string"))) p.push("GameDefinition.levels must be an array of level names");
  if (d.commands !== undefined && (typeof d.commands !== "object" || d.commands === null)) p.push("GameDefinition.commands must be an object of functions");
  return p;
}

export function createHeadless<S = any>(def: GameDefinition<S>, opts: HeadlessOptions = {}): HeadlessGame<S> {
  const problems = validateDefinition(def);
  if (problems.length) throw new Error(`invalid GameDefinition:\n  - ${problems.join("\n  - ")}`);
  const data: GameData = opts.data ?? {};
  const maxEvents = opts.maxEvents ?? 10000;
  const rng = createRng(opts.seed ?? 1);
  const recorder = createRecorder();

  let state!: S;
  let frame = 0;
  let seed = 0;
  let level: string | undefined;
  let input: InputFrame = {};
  let log: GameEvent[] = [];
  let dropped = 0; // events removed from the front of `log`
  let stepMsTotal = 0;
  let stepCount = 0;
  let snaps = new Map<string, Snap<S>>();
  let snapSeq = 0;
  let pending: GameEvent[] | null = null; // collects events during one step()/call()

  const ctx: Ctx = {
    rng,
    frame: 0,
    dt: def.fixedDt,
    data,
    emit(e: GameEvent) {
      if (!e || typeof e.type !== "string") throw new Error('ctx.emit(e) needs an event object with a string "type"');
      const ev = { ...e, frame: ctx.frame };
      log.push(ev);
      if (log.length > maxEvents) {
        const cut = log.length - maxEvents;
        log = log.slice(cut);
        dropped += cut;
      }
      pending?.push(ev);
    },
  };

  const entitiesOf = (): Entity[] => {
    const list = def.entities ? def.entities(state) : ((state as any)?.entities ?? []);
    if (!Array.isArray(list)) throw new Error("entities(state) must return an array of { id, type, x?, y? }");
    return list;
  };

  const doReset = (o: { seed: number; level?: string }) => {
    if (!o || typeof o.seed !== "number" || !Number.isFinite(o.seed)) throw new ProtocolError("bad_request", `reset needs a numeric seed (got ${JSON.stringify(o?.seed)})`);
    if (o.level !== undefined && def.levels && !def.levels.includes(o.level)) {
      throw new ProtocolError("not_found", `unknown level "${o.level}" for ${def.id}. Levels: ${def.levels.join(", ")}`);
    }
    seed = o.seed;
    level = o.level;
    rng.setState(createRng(seed).state());
    frame = 0;
    ctx.frame = 0;
    input = {};
    log = [];
    dropped = 0;
    stepMsTotal = 0;
    stepCount = 0;
    snaps = new Map();
    snapSeq = 0;
    recorder.begin(def.id, seed, level);
    state = def.init({ seed, level, data });
    if (state === undefined || state === null) throw new Error(`${def.id}.init() returned ${state}; it must return the initial state object`);
    return { frame, state };
  };

  const stepFrames = (frames: number, src?: InputSource): StepResult => {
    if (!Number.isInteger(frames) || frames < 0) throw new ProtocolError("bad_request", `step(frames) needs an integer >= 0 (got ${frames})`);
    const out: GameEvent[] = [];
    pending = out;
    try {
      if (src !== undefined && typeof src !== "function") input = { ...src };
      for (let i = 0; i < frames; i++) {
        if (typeof src === "function") input = { ...src(frame) };
        recorder.input(frame, input);
        ctx.frame = frame;
        const t0 = performance.now();
        def.step(state, input, ctx);
        stepMsTotal += performance.now() - t0;
        stepCount++;
        frame++;
        ctx.frame = frame;
      }
      recorder.end(frame);
    } finally {
      pending = null;
    }
    return { frame, events: out };
  };

  const doCall = (cmd: string, args?: unknown, record = true): unknown => {
    const fn = def.commands?.[cmd];
    ctx.frame = frame;
    let result: unknown;
    if (typeof fn === "function") {
      result = fn(state, args, ctx);
    } else if (cmd === "setVar") {
      const a = args as { path?: unknown; value?: unknown } | undefined;
      if (!a || typeof a.path !== "string") throw new ProtocolError("bad_request", 'setVar needs args { "path": "player.hp", "value": 3 }');
      result = { path: a.path, previous: json(setPath(state, a.path, json(a.value))) };
    } else {
      const known = [...Object.keys(def.commands ?? {}), ...(def.commands?.setVar ? [] : ["setVar"])];
      throw new ProtocolError("not_found", `unknown command "${cmd}" for ${def.id}. Available: ${known.join(", ")}. Add it to GameDefinition.commands.`);
    }
    if (record) recorder.call(frame, cmd, args);
    return json(result);
  };

  const events = (sinceFrame?: number) => json(sinceFrame === undefined ? log : log.filter((e) => (e.frame ?? 0) >= sinceFrame));

  const game: HeadlessGame<S> = {
    def,
    data,
    get state() {
      return state;
    },
    get frame() {
      return frame;
    },
    get seed() {
      return seed;
    },
    get level() {
      return level;
    },
    rng,
    recorder,
    hello() {
      return {
        engine: "ts-core",
        game: def.id,
        version: KIT_VERSION,
        protocol: PROTOCOL_VERSION,
        capabilities: [
          "step",
          "getState",
          "query",
          "call",
          "setVar",
          "snapshot",
          "restore",
          "replay",
          "events",
          "metrics",
          "ui",
          ...(def.bot ? ["bot"] : []),
          ...(def.done ? ["done"] : []),
          ...Object.keys(def.commands ?? {}).map((c) => `cmd:${c}`),
        ],
        ...(def.levels ? { levels: [...def.levels] } : {}),
        fixedDt: def.fixedDt,
      };
    },
    reset: (o) => doReset(o),
    step: (frames, src) => stepFrames(frames, src),
    getState: () => json(state),
    query(sel = {}) {
      const s = sel ?? {};
      return json(
        entitiesOf().filter((e) => {
          if (s.type !== undefined && e.type !== s.type) return false;
          if (s.id !== undefined && e.id !== s.id) return false;
          if (s.within) {
            if (typeof e.x !== "number" || typeof e.y !== "number") return false;
            const dx = e.x - s.within.x;
            const dy = e.y - s.within.y;
            if (dx * dx + dy * dy > s.within.r * s.within.r) return false;
          }
          return true;
        }),
      );
    },
    call(cmd, args) {
      const out: GameEvent[] = [];
      pending = out;
      try {
        return doCall(cmd, args);
      } finally {
        pending = null;
      }
    },
    snapshot(id) {
      const sid = id ?? `s${++snapSeq}`;
      snaps.set(sid, { state: structuredClone(state), rng: rng.state(), frame, input: { ...input }, eventsAbs: dropped + log.length, trace: recorder.toTrace() });
      return sid;
    },
    restore(id) {
      const s = snaps.get(id);
      if (!s) throw new ProtocolError("not_found", `no snapshot "${id}". Known: ${[...snaps.keys()].join(", ") || "(none — call snapshot() first)"}`);
      state = structuredClone(s.state);
      rng.setState(s.rng);
      frame = s.frame;
      ctx.frame = frame;
      input = { ...s.input };
      const keep = s.eventsAbs - dropped;
      log = keep <= 0 ? [] : log.slice(0, keep);
      recorder.load(s.trace);
    },
    replay(trace, o = {}) {
      const problems = validateTrace(trace);
      if (problems.length) throw new ProtocolError("bad_request", `invalid trace:\n  - ${problems.join("\n  - ")}`);
      if (trace.game !== def.id) throw new ProtocolError("bad_request", `trace is for game "${trace.game}" but the loaded game is "${def.id}"`);
      doReset({ seed: trace.seed, level: trace.level ?? undefined });
      const lastInput = trace.frames.length ? trace.frames[trace.frames.length - 1]!.f + 1 : 0;
      const lastCall = trace.calls?.length ? trace.calls[trace.calls.length - 1]!.f : 0;
      let end = trace.end ?? trace.expect?.frame ?? Math.max(lastInput, lastCall);
      if (o.until !== undefined) end = Math.min(end, o.until);
      const all: GameEvent[] = [];
      let fi = 0;
      let ci = 0;
      const calls = trace.calls ?? [];
      const runCalls = (f: number) => {
        while (ci < calls.length && calls[ci]!.f <= f) {
          const c = calls[ci++]!;
          const out: GameEvent[] = [];
          pending = out;
          try {
            doCall(c.cmd, c.args);
          } finally {
            pending = null;
          }
          all.push(...out);
        }
      };
      while (frame < end) {
        runCalls(frame);
        while (fi < trace.frames.length && trace.frames[fi]!.f <= frame) input = { ...trace.frames[fi++]!.input };
        all.push(...stepFrames(1).events);
      }
      if (o.until === undefined || o.until >= (trace.end ?? end)) runCalls(frame);
      recorder.end(frame);
      return { frame, events: json(all), state: json(state) };
    },
    events,
    metrics() {
      const custom = def.metrics ? def.metrics(state) : {};
      return { ...custom, frame, entities: entitiesOf().length, avgStepMs: stepCount ? stepMsTotal / stepCount : 0 };
    },
    ui: () => json(def.ui ? def.ui(state) : []),
    raw(op, args) {
      switch (op) {
        case "data":
          return json(data);
        case "input":
          return { ...input };
        case "trace":
          return recorder.toTrace(args as TraceExpect | undefined);
        case "rngState":
          return rng.state();
        default:
          throw new ProtocolError("unsupported", `ts-core raw op "${op}" is not supported. Ops: data, input, trace, rngState`);
      }
    },
    isDone: () => (def.done ? !!def.done(state) : false),
    trace: (expect) => recorder.toTrace(expect),
  };

  doReset({ seed: opts.seed ?? 1, level: opts.level });
  return game;
}
