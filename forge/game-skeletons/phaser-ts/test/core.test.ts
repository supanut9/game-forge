// Unit tests on the pure core. No kit runtime, no Phaser: a tiny local ctx drives the GameDefinition.
import { describe, expect, test } from "bun:test";
import type { Ctx, GameEvent, InputFrame, Rng } from "@supanut9/game-forge-kit/core";
import def, { deriveFeel, FIXED_DT, type FeelData, type State } from "../src/core/index.ts";
import feel from "../data/feel.json";
import rules from "../data/rules.json";
import level_1 from "../data/level_1.json";

const data = { feel, rules, level_1 };

// mulberry32 — deterministic, local to the test.
function testRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(arr: T[]) => arr[Math.floor(next() * arr.length)]!,
    state: () => a,
  };
}

function run(opts: { seed: number; level?: string; frames: number; input?: (s: State, f: number, rng: Rng) => InputFrame }) {
  const rng = testRng(opts.seed);
  const botRng = testRng(opts.seed ^ 0x9e3779b9);
  const events: GameEvent[] = [];
  const ctx: Ctx = { rng, frame: 0, dt: def.fixedDt, data, emit: (e) => events.push({ ...e, frame: ctx.frame }) };
  const state = def.init({ seed: opts.seed, level: opts.level, data });
  for (let f = 0; f < opts.frames; f++) {
    ctx.frame = f;
    const input = opts.input ? opts.input(state, f, botRng) : {};
    def.step(state, input, ctx);
    if (def.done?.(state)) break;
  }
  return { state, events };
}

describe("feel derivation", () => {
  test("gravity = 2h/t² and takeoff speed = 2h/t from data/feel.json", () => {
    const ph = deriveFeel(feel as FeelData, FIXED_DT);
    const h = feel.jump.height_tiles * feel.tile_px; // 56 px
    const t = feel.jump.time_to_apex_s;
    expect(ph.jumpHeight).toBe(h);
    expect(ph.gRise).toBeCloseTo((2 * h) / (t * t), 9);
    expect(ph.jumpVelocity).toBeCloseTo((2 * h) / t, 9);
    expect(ph.gFall).toBeCloseTo(ph.gRise * feel.jump.fall_gravity_mult, 9);
    // v0² / 2g must give back the height.
    expect((ph.jumpVelocity * ph.jumpVelocity) / (2 * ph.gRise)).toBeCloseTo(h, 9);
  });

  test("dash covers distance_tiles over duration_frames", () => {
    const ph = deriveFeel(feel as FeelData, FIXED_DT);
    expect(ph.dashSpeed * ph.dashFrames * FIXED_DT).toBeCloseTo(feel.dash.distance_tiles * feel.tile_px, 9);
  });

  test("a simulated jump peaks at the feel height and time", () => {
    const { state, events } = run({ seed: 1, level: "test_flat", frames: 90, input: () => ({ jump: true }) });
    expect(state.player.jumpPeakTiles).toBeCloseTo(feel.jump.height_tiles, 3);
    expect(state.player.jumpApexS).toBeCloseTo(feel.jump.time_to_apex_s, 3);
    expect(events.filter((e) => e.type === "jump")).toHaveLength(1);
    expect(events.filter((e) => e.type === "land")).toHaveLength(1);
    expect(state.player.onGround).toBe(true);
  });
});

describe("determinism", () => {
  const botRun = (seed: number) => run({ seed, level: "level_1", frames: 1800, input: (s, _f, r) => def.bot!(s, r) });

  test("same seed + same inputs = identical state and events", () => {
    const a = botRun(7);
    const b = botRun(7);
    expect(JSON.stringify(a.state)).toBe(JSON.stringify(b.state));
    expect(JSON.stringify(a.events)).toBe(JSON.stringify(b.events));
  });

  test("different seeds give different runs", () => {
    expect(JSON.stringify(botRun(1).events)).not.toBe(JSON.stringify(botRun(2).events));
  });

  test("the bot collects embers on level_1", () => {
    const { state } = botRun(3);
    expect(state.player.embers).toBeGreaterThan(0);
    expect(def.metrics!(state).embers).toBe(state.player.embers);
  });

  test("state is plain JSON (snapshots and traces depend on it)", () => {
    const { state } = botRun(5);
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
  });
});

describe("commands and ui", () => {
  test("spawn, give and setVar", () => {
    const rng = testRng(1);
    const ctx: Ctx = { rng, frame: 0, dt: FIXED_DT, data, emit: () => {} };
    const s = def.init({ seed: 1, level: "test_flat", data });
    expect(def.commands!.spawn!(s, { type: "ember", x: 50, y: 300 }, ctx)).toMatch(/^ember-/);
    expect(def.commands!.spawn!(s, { type: "goblin", x: 10, y: 0 }, ctx)).toMatch(/^goblin-/);
    expect(def.entities!(s).filter((e) => e.type === "goblin")).toHaveLength(1);
    expect(def.commands!.give!(s, { item: "ember", n: 2 }, ctx)).toBe(2);
    def.commands!.setVar!(s, { path: "player.hp", value: 1 }, ctx);
    expect(s.player.hp).toBe(1);
  });

  test("HUD nodes carry text, size and colors", () => {
    const s = def.init({ seed: 1, level: "level_1", data });
    const nodes = def.ui!(s);
    const embers = nodes.find((n) => n.id === "hud.embers")!;
    expect(embers.text).toBe(`Embers 0/${level_1.embers.goal}`);
    for (const n of nodes) {
      expect(n.fontPx).toBeGreaterThan(0);
      expect(n.fg).toMatch(/^#[0-9a-f]{6}$/i);
      expect(n.bg).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});
