import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import {
  createRecorder,
  createRng,
  GameConfigError,
  loadGameConfig,
  loadGameData,
  normalizeGameConfig,
  resolvePath,
  stateHash,
  validateTrace,
} from "../src/core/index.ts";
import { createHeadless, KIT_VERSION } from "../src/adapters/ts-core/index.ts";
import { handleRequest, protocolRequestSchema } from "../src/protocol/index.ts";
import toy from "./fixtures/toy-game/src/core/index.ts";
import pkg from "../package.json" with { type: "json" };

const FIXTURE = join(import.meta.dir, "fixtures", "toy-game");
const data = await loadGameData(join(FIXTURE, "data"));
const bot = (frame: number) => ({ right: frame % 200 < 120, left: frame % 200 >= 150, jump: frame % 37 === 0 });

describe("rng", () => {
  test("same seed → same sequence; state round-trips", () => {
    const a = createRng(42);
    const b = createRng(42);
    const seqA = Array.from({ length: 50 }, () => a.next());
    expect(Array.from({ length: 50 }, () => b.next())).toEqual(seqA);
    expect(seqA.every((v) => v >= 0 && v < 1)).toBe(true);
    const s = a.state();
    const x = [a.int(1, 6), a.int(1, 6), a.pick(["a", "b", "c"])];
    a.setState(s);
    expect([a.int(1, 6), a.int(1, 6), a.pick(["a", "b", "c"])]).toEqual(x);
    expect(createRng(1).next()).not.toBe(createRng(2).next());
  });
  test("rejects bad args with clear messages", () => {
    expect(() => createRng(1).int(5, 1)).toThrow("min <= max");
    expect(() => createRng(1).pick([])).toThrow("non-empty");
  });
});

describe("data + config", () => {
  test("loadGameData keys by basename and nests subfolders", () => {
    expect(data.player.speed).toBe(2);
    expect(data.levels.flat.width).toBe(320);
    expect(data.levels.wide.coinEvery).toBe(30);
  });
  test("loadGameConfig walks up and applies defaults", async () => {
    const c = await loadGameConfig(join(FIXTURE, "src", "core"));
    expect(c.root).toBe(FIXTURE);
    expect(c.config.name).toBe("toy-game");
    expect(c.config.web.port).toBe(5173);
    expect(c.config.modules).toEqual({ story: false, voice: false });
    expect(c.config.sweep).toEqual({ seeds: 20, maxFrames: 900 });
  });
  test("invalid config lists every problem with a fix", () => {
    try {
      normalizeGameConfig({ engine: "unity", web: { port: "x" } });
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(GameConfigError);
      const msg = (e as Error).message;
      expect(msg).toContain('"format": "game-config/v1"');
      expect(msg).toContain('missing "name"');
      expect(msg).toContain('"engine" must be "phaser" or "godot" (got "unity")');
      expect(msg).toContain('"web.port" must be an integer');
    }
  });
});

describe("headless determinism", () => {
  const run = (seed: number) => {
    const g = createHeadless(toy, { data });
    g.reset({ seed, level: "flat" });
    g.step(600, bot);
    return JSON.stringify(g.getState());
  };
  test("same seed twice → identical getState JSON after 600 frames", () => {
    expect(run(7)).toBe(run(7));
  });
  test("different seed → different state", () => {
    expect(run(7)).not.toBe(run(8));
  });
  test("hello reports engine, version, capabilities", () => {
    const h = createHeadless(toy, { data }).hello();
    expect(h.engine).toBe("ts-core");
    expect(h.game).toBe("toy-game");
    expect(h.version).toBe(KIT_VERSION);
    expect(KIT_VERSION).toBe(pkg.version);
    expect(h.capabilities).toEqual(expect.arrayContaining(["step", "query", "snapshot", "replay", "ui", "bot", "cmd:spawn"]));
  });
  test("events are stamped with the frame they happened on", () => {
    const g = createHeadless(toy, { data });
    g.step(5);
    const r = g.step(1, { jump: true });
    expect(r.events).toEqual([{ type: "jump", frame: 5 }]);
    expect(g.events(5)).toHaveLength(1);
    expect(g.frame).toBe(6);
  });
  test("input is held until changed", () => {
    const g = createHeadless(toy, { data });
    g.step(10, { right: true });
    g.step(10);
    expect(g.getState().player.x).toBe(16 + 40);
  });
  test("unknown level fails with the list of levels", () => {
    expect(() => createHeadless(toy, { data }).reset({ seed: 1, level: "moon" })).toThrow("Levels: flat, wide");
  });
});

describe("snapshot / restore / call / query", () => {
  test("restore returns to an identical state and continues identically", () => {
    const g = createHeadless(toy, { data, seed: 3 });
    g.step(100, bot);
    const id = g.snapshot();
    const at = JSON.stringify(g.getState());
    g.step(250, bot);
    const later = JSON.stringify(g.getState());
    const laterEvents = g.events().length;
    g.restore(id);
    expect(JSON.stringify(g.getState())).toBe(at);
    expect(g.frame).toBe(100);
    g.step(250, bot);
    expect(JSON.stringify(g.getState())).toBe(later);
    expect(g.events().length).toBe(laterEvents);
    expect(() => g.restore("nope")).toThrow('no snapshot "nope"');
  });
  test("call routes to commands; setVar is built in; unknown commands list the options", () => {
    const g = createHeadless(toy, { data });
    g.call("spawn", { type: "coin", x: 200 });
    expect(g.query({ type: "coin" }).map((e) => e.x)).toContain(200);
    expect(g.call("give", { score: 3 })).toBe(3);
    g.call("setVar", { path: "player.x", value: 50 });
    expect(g.getState().player.x).toBe(50);
    expect(() => g.call("setVar", { path: "player.nope.deep", value: 1 })).toThrow('"player.nope" does not exist');
    expect(() => g.call("teleport", {})).toThrow("Available: spawn, give, setVar");
  });
  test("query filters by type, id and radius", () => {
    const g = createHeadless(toy, { data });
    g.call("spawn", { type: "coin", x: 30 });
    expect(g.query({ id: "player" })).toHaveLength(1);
    expect(g.query({ type: "coin", within: { x: 16, y: 100, r: 15 } }).map((e) => e.x)).toEqual([30]);
    expect(g.metrics()).toMatchObject({ frame: 0, entities: g.query().length, score: 0 });
    expect(g.ui()[0]).toMatchObject({ id: "score", text: "Score 0" });
  });
});

describe("trace + replay", () => {
  test("recorder stores only input changes", () => {
    const r = createRecorder();
    r.begin("g", 1);
    r.input(0, {});
    r.input(1, { right: true });
    r.input(2, { right: true });
    r.input(3, {});
    r.end(4);
    expect(r.toTrace().frames).toEqual([
      { f: 1, input: { right: true } },
      { f: 3, input: {} },
    ]);
  });
  test("replay of a recorded trace reproduces the state exactly (incl. calls)", () => {
    const g = createHeadless(toy, { data });
    g.reset({ seed: 11, level: "wide" });
    g.step(90, bot);
    g.call("spawn", { type: "coin", x: 300 });
    g.step(400, bot);
    const finalState = g.getState();
    const trace = g.trace({ hash: stateHash(finalState) });
    expect(validateTrace(trace)).toEqual([]);
    expect(trace.frames.length).toBeLessThan(60); // sparse
    expect(trace.calls).toEqual([{ f: 90, cmd: "spawn", args: { type: "coin", x: 300 } }]);

    const fresh = createHeadless(toy, { data });
    const r = fresh.replay(JSON.parse(JSON.stringify(trace)));
    expect(r.frame).toBe(490);
    expect(r.state).toEqual(finalState);
    expect(stateHash(r.state)).toBe(trace.expect!.hash!);
    expect(fresh.replay(trace, { until: 50 }).frame).toBe(50);
  });
  test("replay rejects a trace for another game", () => {
    const g = createHeadless(toy, { data });
    expect(() => g.replay({ format: "trace/v1", game: "other", seed: 1, frames: [] })).toThrow('trace is for game "other"');
  });
});

describe("paths + protocol", () => {
  test("resolvePath handles indices and count()", () => {
    const s = { enemies: [{ hp: 3, type: "a" }, { hp: 0, type: "b" }, { hp: 1, type: "a" }] };
    expect(resolvePath(s, "enemies.0.hp").value).toBe(3);
    expect(resolvePath(s, "enemies[1].hp").value).toBe(0);
    expect(resolvePath(s, "enemies.length").value).toBe(3);
    expect(resolvePath(s, "count(enemies)").value).toBe(3);
    expect(resolvePath(s, "count(enemies, type=a)").value).toBe(2);
    expect(resolvePath(s, "enemies.5.hp")).toMatchObject({ found: false, missingAt: "enemies.5" });
  });
  test("handleRequest dispatches and maps errors", async () => {
    const g = createHeadless(toy, { data });
    expect(await handleRequest(g, { id: 1, method: "step", params: { frames: 3, input: { right: true } } })).toEqual({ id: 1, ok: true, result: { frame: 3, events: [] } });
    const snap = await handleRequest(g, { method: "snapshot" });
    expect(snap).toMatchObject({ ok: true, result: { id: "s1", frame: 3 } });
    expect(await handleRequest(g, { method: "restore", params: { id: "zz" } })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await handleRequest(g, { method: "screenshot" })).toMatchObject({ ok: false, error: { code: "unsupported" } });
    expect(await handleRequest(g, { method: "fly" as any })).toMatchObject({ ok: false, error: { code: "unknown_method" } });
    expect(protocolRequestSchema.properties.method.enum).toContain("replay");
  });
  test("request schema compiles with ajv", async () => {
    const Ajv = (await import("ajv")).default;
    const ajv = new Ajv({ strict: false });
    const validate = ajv.compile(protocolRequestSchema);
    expect(validate({ method: "step", params: { frames: 10 } })).toBe(true);
    expect(validate({ method: "step", params: { frames: -1 } })).toBe(false);
    expect(validate({ method: "reset", params: {} })).toBe(false);
  });
});
