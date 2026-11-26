import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildFeedback, collectLeaves, deepMerge, replaceInPlace, sliderRange } from "../src/devpanel/index.ts";
import { ForgeHttpError, handleFeedback, handleSave, nextFeedbackNumber, resolveDataPath } from "../src/devpanel/vite-plugin.ts";

const roots: string[] = [];
function gameRoot() {
  const root = mkdtempSync(join(tmpdir(), "gf-devpanel-"));
  roots.push(root);
  mkdirSync(join(root, "data"));
  writeFileSync(join(root, "data", "feel.json"), "{}\n");
  return root;
}
afterAll(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })));

const status = (fn: () => unknown) => {
  try {
    fn();
    return 200;
  } catch (e) {
    return e instanceof ForgeHttpError ? e.status : 500;
  }
};

describe("panel helpers", () => {
  test("collectLeaves finds numbers and booleans, skips spec", () => {
    const leaves = collectLeaves({ spec: "design/02-feel.yaml", tile_px: 16, jump: { h: 3.5, air: false }, list: [{ x: 1 }], name: "x" });
    expect(leaves.map((l) => l.path.join("."))).toEqual(["tile_px", "jump.h", "jump.air", "list.0.x"]);
  });

  test("sliderRange is ±50%", () => {
    expect(sliderRange(16)).toEqual({ min: 8, max: 24, step: 1 });
    expect(sliderRange(0.34)).toMatchObject({ min: 0.17, max: 0.51 });
    expect(sliderRange(-10)).toMatchObject({ min: -15, max: -5 });
    expect(sliderRange(0)).toMatchObject({ min: -1, max: 1 });
  });

  test("variants merge onto data in place and revert", () => {
    const data: Record<string, any> = { feel: { jump: { height_tiles: 3.5, time_to_apex_s: 0.34 } } };
    const ref = data.feel;
    const base = JSON.parse(JSON.stringify(data));
    deepMerge(data, { feel: { jump: { height_tiles: 4 } } });
    expect(data.feel.jump).toEqual({ height_tiles: 4, time_to_apex_s: 0.34 });
    expect(data.feel).toBe(ref);
    replaceInPlace(data, base);
    expect(data).toEqual(base);
  });

  test("feedback is a replayable trace/v1 with the note", () => {
    const fb = buildFeedback({ trace: { format: "trace/v1", game: "g", seed: 3, frames: [{ f: 0, input: { right: true } }] }, note: "hi", meta: { at: "t", url: "u", userAgent: "a" } });
    expect(fb).toMatchObject({ format: "trace/v1", game: "g", seed: 3, note: "hi" });
    expect(fb.frames).toHaveLength(1);
  });
});

describe("vite plugin handlers", () => {
  test("save writes only data/*.json", () => {
    const root = gameRoot();
    expect(handleSave(root, "data", { file: "data/feel.json", json: { a: 1 } })).toEqual({ ok: true, file: "data/feel.json" });
    expect(JSON.parse(readFileSync(join(root, "data", "feel.json"), "utf8"))).toEqual({ a: 1 });
    handleSave(root, "data", { file: "data/variants/jump-d.json", json: { patch: {} } });
    expect(existsSync(join(root, "data", "variants", "jump-d.json"))).toBe(true);
  });

  test("save rejects traversal, absolute, other folders, other extensions, symlink escapes", () => {
    const root = gameRoot();
    mkdirSync(join(root, "outside"));
    symlinkSync(join(root, "outside"), join(root, "data", "link"));
    for (const file of ["data/../package.json", "../x.json", "/etc/x.json", "src/x.json", "data/x.ts", "data\\..\\x.json", "data/link/x.json", "data"]) {
      expect(status(() => resolveDataPath(root, "data", file))).toBeGreaterThanOrEqual(400);
    }
    expect(existsSync(join(root, "outside", "x.json"))).toBe(false);
    expect(status(() => handleSave(root, "data", { file: "data/feel.json" }))).toBe(400);
  });

  test("feedback writes traces/feedback-<n>.json and reports/feedback/<n>.png", () => {
    const root = gameRoot();
    expect(nextFeedbackNumber(root)).toBe(1);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64");
    const r1 = handleFeedback(root, { format: "trace/v1", game: "g", seed: 1, frames: [], note: "n", screenshot: `data:image/png;base64,${png}` });
    expect(r1).toEqual({ ok: true, n: 1, trace: "traces/feedback-1.json", screenshot: "reports/feedback/1.png" });
    expect(existsSync(join(root, "reports", "feedback", "1.png"))).toBe(true);
    const saved = JSON.parse(readFileSync(join(root, r1.trace), "utf8"));
    expect(saved).toMatchObject({ format: "trace/v1", note: "n", screenshot: "reports/feedback/1.png" });
    expect(handleFeedback(root, { format: "trace/v1", game: "g", seed: 1, frames: [] }).n).toBe(2);
    expect(status(() => handleFeedback(root, { format: "nope" }))).toBe(400);
    expect(status(() => handleFeedback(root, { format: "trace/v1", frames: [], screenshot: "data:text/html;base64,AA==" }))).toBe(400);
  });
});
