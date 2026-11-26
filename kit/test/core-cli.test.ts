import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const KIT = join(import.meta.dir, "..");
const GAME_CLI = join(KIT, "src", "cli", "game.ts");
const FIXTURE = join(import.meta.dir, "fixtures", "toy-game");

// Success is decided by status only (Bun 1.2 sets .error on non-zero exits).
const game = (cwd: string, ...args: string[]) => {
  const r = spawnSync("bun", [GAME_CLI, ...args], { cwd, encoding: "utf8" });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
};

/** Copy the fixture so reports/ and traces/ never land in the repo; rewrite the kit import to absolute. */
function scratchGame(): string {
  const dir = mkdtempSync(join(tmpdir(), "gf-cli-"));
  cpSync(FIXTURE, dir, { recursive: true });
  const entry = join(dir, "src", "core", "index.ts");
  writeFileSync(entry, readFileSync(entry, "utf8").replace("../../../../../src/core/types.ts", join(KIT, "src", "core", "types.ts")));
  return dir;
}

describe("game CLI", () => {
  test("`game step 120 --seed 3 --json` from the fixture dir prints valid JSON", () => {
    const r = game(FIXTURE, "step", "120", "--seed", "3", "--json");
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.frame).toBe(120);
    expect(Array.isArray(out.events)).toBe(true);
    expect(out.state.player.x).toBe(16);
    expect(game(FIXTURE, "step", "120", "--seed", "3", "--json").stdout).toBe(r.stdout);
  });
  test("step --input holds the input; bad flags explain themselves", () => {
    const r = game(FIXTURE, "step", "10", "--input", '{"right":true}', "--json");
    expect(JSON.parse(r.stdout).state.player.x).toBe(36);
    const bad = game(FIXTURE, "step", "10", "--sed", "3");
    expect(bad.status).toBe(2);
    expect(bad.stderr).toContain("unknown option --sed");
  });
  test("hello, reset and query", () => {
    expect(JSON.parse(game(FIXTURE, "hello").stdout).game).toBe("toy-game");
    expect(JSON.parse(game(FIXTURE, "reset", "--seed", "2", "--level", "wide").stdout).state.width).toBe(640);
    const q = JSON.parse(game(FIXTURE, "query", '{"type":"coin"}', "--frames", "100").stdout);
    expect(q.entities.length).toBeGreaterThan(0);
    expect(q.entities.every((e: { type: string }) => e.type === "coin")).toBe(true);
  });
  test("test --fast fails on the broken fixture scenario and names it", () => {
    const r = game(FIXTURE, "test", "--fast");
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("PASS holding right moves the player");
    expect(r.stdout).toContain("step 3 assert player.x gte 96 but was 80");
    expect(game(FIXTURE, "test", "--fast", "scenarios/move-right.yaml").status).toBe(0);
  });
  test("step --record → replay passes; tampered expect fails", () => {
    const dir = scratchGame();
    try {
      expect(game(dir, "step", "300", "--seed", "4", "--input", '{"right":true}', "--record", "traces/a.json").status).toBe(0);
      const rep = game(dir, "replay", "traces/a.json");
      expect(rep.status).toBe(0);
      expect(rep.stdout).toContain("PASS");
      const t = JSON.parse(readFileSync(join(dir, "traces", "a.json"), "utf8"));
      t.expect.state = { "player.x": { lt: 10 } };
      writeFileSync(join(dir, "traces", "b.json"), JSON.stringify(t));
      const bad = game(dir, "replay", "traces/b.json");
      expect(bad.status).toBe(1);
      expect(bad.stdout).toContain("expect.state player.x lt 10 but was");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  test("sweep + verify --quick write reports", () => {
    const dir = scratchGame();
    try {
      rmSync(join(dir, "scenarios", "zz-broken.yaml"));
      expect(game(dir, "sweep", "--seeds", "5", "--update-baseline").status).toBe(0);
      expect(existsSync(join(dir, "reports", "sweep-baseline.json"))).toBe(true);
      const v = game(dir, "verify", "--quick");
      expect(v.status).toBe(0);
      expect(v.stdout.split("\n").filter(Boolean).length).toBeLessThanOrEqual(10);
      expect(v.stdout).toContain("PASS");
      const rep = JSON.parse(readFileSync(join(dir, "reports", "verify.json"), "utf8"));
      expect(rep.rungs.map((r: { name: string; status: string }) => `${r.name}:${r.status}`)).toEqual([
        "unit:skipped",
        "scenarios:pass",
        "sweep:pass",
        "smoke:skipped",
        "visual:skipped",
      ]);
      expect(existsSync(join(dir, "reports", "verify-summary.md"))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
  test("verify stops at the first failing rung", () => {
    const dir = scratchGame();
    try {
      const v = game(dir, "verify", "--quick");
      expect(v.status).toBe(1);
      expect(v.stdout).toContain("scenarios fail");
      expect(v.stdout).toContain("sweep     not run");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  test("outside a game folder the error says what to do", () => {
    const r = game(tmpdir(), "hello");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("no game.config.json found");
  });
});
