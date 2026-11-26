import { describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { loadGameData } from "../src/core/index.ts";
import { normalizeGameConfig } from "../src/core/config.ts";
import { createHeadless } from "../src/adapters/ts-core/index.ts";
import { loadScenarioFile, parseScenario, runScenario, ScenarioFormatError, checkOp } from "../src/checks/scenario.ts";
import { aggregate, compareSweep, percentile, runSweep } from "../src/checks/sweep.ts";
import { diffPng } from "../src/checks/visual.ts";
import { runSmoke } from "../src/checks/smoke.ts";
import toy from "./fixtures/toy-game/src/core/index.ts";

const FIXTURE = join(import.meta.dir, "fixtures", "toy-game");
const data = await loadGameData(join(FIXTURE, "data"));
const game = () => createHeadless(toy, { data });

describe("scenario runner", () => {
  test("passing scenario covers every step kind", async () => {
    const scn = await loadScenarioFile(join(FIXTURE, "scenarios", "move-right.yaml"));
    const r = runScenario(scn, game(), "scenarios/move-right.yaml");
    expect(r.failures).toEqual([]);
    expect(r.passed).toBe(true);
    expect(new Set(r.steps.map((s) => s.kind))).toEqual(new Set(["input", "step", "assert", "call", "assert_query", "expect_event", "snapshot", "restore"]));
  });
  test("failing scenario gives a precise message and stops", async () => {
    const scn = await loadScenarioFile(join(FIXTURE, "scenarios", "zz-broken.yaml"));
    const r = runScenario(scn, game());
    expect(r.passed).toBe(false);
    expect(r.failures).toEqual(["step 3 assert player.x gte 96 but was 80"]);
    expect(r.steps).toHaveLength(3);
  });
  test("expect_event and assert_query failures say what was seen", () => {
    const scn = parseScenario(`
format: scenario/v1
name: x
steps:
  - step: 2
  - expect_event: { type: dash, count: 1 }
`);
    expect(runScenario(scn, game()).failures[0]).toBe("step 2 expect_event dash count eq 1 but was 0 (events so far: none)");
    const q = parseScenario(`
format: scenario/v1
name: q
steps:
  - assert_query: { selector: { type: goblin }, count: { gte: 1 } }
`);
    expect(runScenario(q, game()).failures[0]).toBe('step 1 assert_query {"type":"goblin"} count gte 1 but was 0');
  });
  test("missing paths, needs and restore-without-snapshot are explained", () => {
    const scn = parseScenario(`
format: scenario/v1
name: m
steps:
  - assert: { "player.z": { exists: true } }
`);
    expect(runScenario(scn, game()).failures[0]).toBe("step 1 assert player.z exists but it is missing");
    const needs = parseScenario("format: scenario/v1\nname: n\nneeds: [teleport]\nsteps:\n  - step: 1\n");
    expect(runScenario(needs, game()).failures[0]).toStartWith("needs [teleport] but the game's capabilities are:");
    const rs = parseScenario("format: scenario/v1\nname: r\nsteps:\n  - restore: a\n");
    expect(runScenario(rs, game()).failures[0]).toContain('restore "a" but no snapshot');
  });
  test("format errors point at the step and the fix", () => {
    try {
      parseScenario("format: scenario/v1\nname: bad\nsteps:\n  - step: 1\n  - asert: { x: 1 }\n", "scenarios/bad.yaml");
      throw new Error("should throw");
    } catch (e) {
      expect(e).toBeInstanceOf(ScenarioFormatError);
      expect((e as Error).message).toContain('step 2 has unknown key "asert"');
    }
  });
  test("ops", () => {
    expect(checkOp(true, 5, { gt: 4, lte: 5 })).toBeNull();
    expect(checkOp(true, 1.23456, { approx: { value: 1.2, tol: 0.01 } })).toBe("approx 1.2±0.01 but was 1.2346");
    expect(checkOp(true, "a", { ne: "a" })).toBe("ne a but was a");
    expect(checkOp(true, 1, { between: 2 } as any)).toContain('unknown op "between"');
  });
});

describe("sweep", () => {
  test("aggregates per-metric stats and is deterministic", () => {
    const a = runSweep(toy, { seeds: 10, maxFrames: 900, data });
    const b = runSweep(toy, { seeds: 10, maxFrames: 900, data });
    expect(a).toEqual(b);
    expect(a.seeds).toBe(10);
    expect(a.runs.map((r) => r.seed)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(Object.keys(a.metrics).sort()).toEqual(["frames", "jumps", "score"]);
    const s = a.metrics.frames!;
    expect(s.p10).toBeLessThanOrEqual(s.p50);
    expect(s.p50).toBeLessThanOrEqual(s.p90);
    expect(s.min).toBeLessThanOrEqual(s.mean);
    expect(a.doneRate).toBeGreaterThan(0);
  });
  test("percentiles and baseline shifts", () => {
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50)).toBe(5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90)).toBe(9);
    const base = { metrics: aggregate([{ score: 10 }, { score: 10 }]) };
    expect(compareSweep({ metrics: aggregate([{ score: 11 }, { score: 11 }]) }, base)).toEqual([]);
    const shifts = compareSweep({ metrics: aggregate([{ score: 13 }, { score: 13 }]) }, base);
    expect(shifts.map((s) => `${s.metric}.${s.stat}`)).toEqual(["score.mean", "score.p50"]);
    expect(shifts[0]!.change).toBeCloseTo(0.3);
  });
  test("needs a bot", () => {
    expect(() => runSweep({ ...toy, bot: undefined }, { seeds: 1, maxFrames: 10, data })).toThrow("has no bot");
  });
});

describe("visual diff", () => {
  const png = (w: number, h: number, fill: (x: number, y: number) => [number, number, number]) => {
    const p = new PNG({ width: w, height: h });
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const [r, g, b] = fill(x, y);
        p.data[i] = r;
        p.data[i + 1] = g;
        p.data[i + 2] = b;
        p.data[i + 3] = 255;
      }
    return PNG.sync.write(p);
  };
  test("identical images → 0 diff; changed block counted; size mismatch explained", () => {
    const a = png(10, 10, () => [0, 0, 0]);
    const b = png(10, 10, (x, y) => (x < 2 && y < 5 ? [255, 255, 255] : [0, 0, 0]));
    const same = diffPng(a, a);
    expect("error" in same ? -1 : same.diffPixels).toBe(0);
    const d = diffPng(a, b);
    expect("error" in d ? -1 : d.diffPixels).toBe(10);
    expect("error" in d ? -1 : d.ratio).toBeCloseTo(0.1);
    expect(diffPng(a, png(5, 5, () => [0, 0, 0]))).toEqual({ error: "size differs: baseline 10x10, fresh 5x5" });
  });
});

describe("smoke", () => {
  test("serves dist, waits for __GAME__.ready and catches page errors (or skips without chromium)", async () => {
    const root = mkdtempSync(join(tmpdir(), "gf-smoke-"));
    cpSync(join(FIXTURE, "game.config.json"), join(root, "game.config.json"));
    mkdirSync(join(root, "dist"));
    const page = (extra: string) =>
      `<!doctype html><html><body><canvas width="32" height="32"></canvas><script>window.__GAME__={ready:true,metrics(){return{frame:1}}};${extra}</script></body></html>`;
    const config = normalizeGameConfig({ format: "game-config/v1", name: "t", build: "" });
    writeFileSync(join(root, "dist", "index.html"), page(""));
    const ok = await runSmoke({ root, config, idleMs: 50 });
    if (ok.status === "skipped") {
      expect(ok.reason).toStartWith("skipped:");
      return;
    }
    expect(ok.status).toBe("pass");
    writeFileSync(join(root, "dist", "index.html"), page("setTimeout(()=>{throw new Error('boom')},10)"));
    const bad = await runSmoke({ root, config, idleMs: 50 });
    expect(bad.status).toBe("fail");
    expect(bad.errors.join(" ")).toContain("boom");
  }, 30_000);
});
