import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { classifyGamePath, specCheck } from "../src/checks/spec-check.ts";

const HUB = resolve(import.meta.dir, "..", "..");
const TEMPLATES = join(HUB, "forge", "templates");
const SCHEMAS = join(HUB, "forge", "schemas");
const HOOKS = join(HUB, "forge", "hooks");
const tpl = (name: string) => readFileSync(join(TEMPLATES, name), "utf8");

let tmp: string;
beforeAll(() => {
  tmp = realpathSync(mkdtempSync(join(tmpdir(), "gf-spec-check-")));
});
afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

function scratch(name: string, files: Record<string, string | Buffer>): string {
  const dir = join(tmp, name);
  mkdirSync(dir, { recursive: true });
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), body);
  }
  return dir;
}

const check = (cwd: string, paths: string[], extra: Partial<Parameters<typeof specCheck>[0]> = {}) =>
  specCheck({ cwd, paths, schemasDir: SCHEMAS, git: false, ...extra });

const messages = (r: Awaited<ReturnType<typeof specCheck>>) => r.files.flatMap((f) => f.findings.map((x) => `${x.level}: ${x.message}`));

function git(cwd: string, ...args: string[]) {
  const r = spawnSync("git", ["-c", "user.email=gf@example.test", "-c", "user.name=gf", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
}

describe("templates", () => {
  test("every template passes spec-check with no warnings", async () => {
    const r = await specCheck({ cwd: HUB, paths: [TEMPLATES], git: false });
    expect(messages(r)).toEqual([]);
    expect(r.ok).toBe(true);
    const expected = readdirSync(TEMPLATES).filter((f) => !f.endsWith(".txt")).length;
    expect(r.summary.pass).toBe(expected);
  });

  test("every template starts with its format", () => {
    for (const f of readdirSync(TEMPLATES).filter((x) => !x.endsWith(".txt"))) {
      const text = tpl(f);
      const first = f.endsWith(".md") ? text.split("\n")[1] : f.endsWith(".json") ? text.split("\n")[1] : text.split("\n")[0];
      expect(first, f).toMatch(/"?format"?:\s*"?[a-z-]+\/v1/);
    }
  });

  test("every format schema has a template or is machine-written", () => {
    const machine = new Set(["markup", "manifest", "trace"]);
    const fmts = readdirSync(SCHEMAS)
      .map((f) => JSON.parse(readFileSync(join(SCHEMAS, f), "utf8"))["x-format"])
      .filter(Boolean)
      .map((f: string) => f.split("/")[0]);
    const covered = readdirSync(TEMPLATES).map((f) => {
      const m = /"?format"?:\s*"?([a-z-]+)\/v1/.exec(tpl(f));
      return m?.[1];
    });
    for (const f of fmts) if (!machine.has(f)) expect(covered, f).toContain(f);
  });
});

describe("cards", () => {
  const loop = tpl("01-loop.md");

  test("a card missing visual.height_px fails", async () => {
    const dir = scratch("no-height", { "card.yaml": tpl("card.yaml").replace(/^\s*height_px:.*\n/m, ""), "01-loop.md": loop });
    const r = await check(dir, ["card.yaml"]);
    expect(r.ok).toBe(false);
    expect(r.files[0]!.result).toBe("fail");
    expect(messages(r).join("\n")).toContain("/visual: must have required property 'height_px'");
  });

  test("a misspelled field fails", async () => {
    const dir = scratch("typo", { "card.yaml": tpl("card.yaml").replace("silhouette:", "silhoutte:"), "01-loop.md": loop });
    const r = await check(dir, ["card.yaml"]);
    expect(messages(r).join("\n")).toContain('unknown field "silhoutte"');
  });

  test("card/v2 is an unknown format", async () => {
    const dir = scratch("v2", { "card.yaml": tpl("card.yaml").replace("format: card/v1", "format: card/v2") });
    const r = await check(dir, ["card.yaml"]);
    expect(r.ok).toBe(false);
    expect(messages(r).join("\n")).toContain('unknown format "card/v2"');
  });

  test("an older version than the latest schema is a warning", async () => {
    const schemas = scratch("schemas-v2", {});
    cpSync(SCHEMAS, schemas, { recursive: true });
    const v2 = JSON.parse(readFileSync(join(SCHEMAS, "card.schema.json"), "utf8"));
    v2.$id = "https://game-forge.dev/schemas/card-v2.json";
    v2["x-format"] = "card/v2";
    v2.properties.format = { const: "card/v2" };
    writeFileSync(join(schemas, "card.v2.schema.json"), JSON.stringify(v2));
    const dir = scratch("old", { "card.yaml": tpl("card.yaml"), "01-loop.md": loop });
    const r = await check(dir, ["card.yaml"], { schemasDir: schemas });
    expect(r.ok).toBe(true);
    expect(r.files[0]!.result).toBe("warn");
    expect(messages(r).join("\n")).toContain("on old format card/v1; latest is card/v2");
  });

  test("a pillar missing from 01-loop.md fails", async () => {
    const dir = scratch("pillar", { "card.yaml": tpl("card.yaml").replace("[pillar-one]", "[made-up]"), "01-loop.md": loop });
    const r = await check(dir, ["card.yaml"]);
    expect(messages(r).join("\n")).toContain('pillar "made-up" is not declared');
  });

  test("a locked visual.ref must match its sha256", async () => {
    const png = Buffer.from("fake png bytes");
    const sha = createHash("sha256").update(png).digest("hex");
    const card = tpl("card.yaml").replace('ref: ""', `ref: ref/turnaround.png\n  ref_sha256: ${sha}`);
    const dir = scratch("lock", { "card.yaml": card, "01-loop.md": loop, "ref/turnaround.png": png });
    expect((await check(dir, ["card.yaml"])).ok).toBe(true);
    writeFileSync(join(dir, "ref/turnaround.png"), "edited");
    const r = await check(dir, ["card.yaml"]);
    expect(r.ok).toBe(false);
    expect(messages(r).join("\n")).toContain("changed since it was locked");
  });

  test("an approved card needs visual.ref", async () => {
    const dir = scratch("approved-no-ref", { "card.yaml": tpl("card.yaml").replace("status: draft", "status: approved").replace(/^\s*ref: "".*\n/m, ""), "01-loop.md": loop });
    const r = await check(dir, ["card.yaml"]);
    expect(messages(r).join("\n")).toContain("/visual: must have required property 'ref'");
  });
});

describe("markdown and other formats", () => {
  test("markdown missing a required heading fails", async () => {
    const dir = scratch("pitch", { "00-pitch.md": tpl("00-pitch.md").replace("## Playback", "## Something else") });
    const r = await check(dir, ["00-pitch.md"]);
    expect(r.ok).toBe(false);
    expect(messages(r).join("\n")).toContain('missing heading "## Playback"');
  });

  test("a heading inside an HTML comment does not count", async () => {
    const dir = scratch("pitch-comment", { "00-pitch.md": tpl("00-pitch.md").replace("## Playback", "<!-- ## Playback -->") });
    expect((await check(dir, ["00-pitch.md"])).ok).toBe(false);
  });

  test("teach-back needs two examples", async () => {
    const dir = scratch("tb", { "teach-back.md": tpl("teach-back.md").replace("- Example: TODO\n- Example: TODO", "- Example: only one") });
    expect(messages(await check(dir, ["teach-back.md"])).join("\n")).toContain('"## Examples" needs at least 2 list item(s), found 1');
  });

  test("GAME.md without a format fails; other unformatted files are skipped", async () => {
    const dir = scratch("known-names", { "GAME.md": "# Game\n\n## Pitch\n", "notes.md": "# notes\n" });
    const r = await check(dir, ["GAME.md", "notes.md"]);
    expect(r.files.find((f) => f.path === "GAME.md")!.result).toBe("fail");
    expect(r.files.find((f) => f.path === "notes.md")!.result).toBe("skip");
  });

  test("map tiles must only use legend characters, and the .txt is checked via its yaml", async () => {
    const dir = scratch("map", { "map.yaml": tpl("map.yaml"), "map.txt": tpl("map.txt").replace("P.....", "P..X..") });
    const r = await check(dir, ["map.txt"]);
    expect(r.ok).toBe(false);
    expect(messages(r).join("\n")).toContain('missing from legend: "X"');
  });

  test("dialogue references and reachability", async () => {
    const d = tpl("dialogue.yaml").replace("next: done", "next: nowhere");
    const r = await check(scratch("dlg", { "dialogue.yaml": d }), ["dialogue.yaml"]);
    const all = messages(r).join("\n");
    expect(all).toContain('points at missing node "nowhere"');
    expect(all).toContain(`node "done" can't be reached from start`);
  });

  test("anim hit_frame must be inside the animation", async () => {
    const r = await check(scratch("anim", { "anim.yaml": tpl("anim.yaml").replace("hit_frame: null", "hit_frame: 9") }), ["anim.yaml"]);
    expect(messages(r).join("\n")).toContain("hit_frame 9 is outside 0-3");
  });

  test("machine formats validate (markup, manifest, trace)", async () => {
    const dir = scratch("machine", {
      "feedback.json": JSON.stringify({ format: "markup/v1", decision: "changes", at: "2026-11-26T10:00:00Z", by: "you", marks: [{ n: 1, image: "compare", note: "sword shorter", bbox: [1, 2, 3, 4] }] }),
      "manifest.json": JSON.stringify({ format: "manifest/v1", entries: [{ file: "a.png", source: "ai", tool: "t", model: "m", licence: "ok", disclosure: "pre-generated" }] }),
      "trace.json": JSON.stringify({ format: "trace/v1", game: "demo", seed: 7, level: null, frames: [{ f: 0, input: { right: true } }] }),
      "bad-manifest.json": JSON.stringify({ format: "manifest/v1", entries: [{ file: "a.png", source: "ai", licence: "ok" }] }),
    });
    const r = await check(dir, ["feedback.json", "manifest.json", "trace.json", "bad-manifest.json"]);
    expect(r.files.map((f) => f.result)).toEqual(["pass", "pass", "pass", "fail"]);
  });

  test("--json-style report via --all skips unformatted files and node_modules", async () => {
    const dir = scratch("all", { "a/card.yaml": tpl("card.yaml"), "a/01-loop.md": tpl("01-loop.md"), "node_modules/x/card.yaml": "format: card/v9\n", "README.md": "# hi\n" });
    const r = await specCheck({ cwd: dir, all: true, schemasDir: SCHEMAS, git: false });
    expect(r.files.map((f) => f.path).sort()).toEqual(["a/01-loop.md", "a/card.yaml"]);
  });
});

describe("decisions rule (git)", () => {
  test("an approved spec changed without a decisions.md entry fails, and passes once logged", async () => {
    const png = Buffer.from("ref");
    const sha = createHash("sha256").update(png).digest("hex");
    const card = tpl("card.yaml")
      .replace("status: draft", "status: approved")
      .replace("id: new_thing", "id: ember_knight")
      .replace('ref: ""', `ref: ref/turnaround.png\n  ref_sha256: ${sha}`)
      .replace(/TODO[^"\n]*/g, "set");
    const repo = scratch("git-repo", {
      "design/01-loop.md": tpl("01-loop.md"),
      "design/decisions.md": tpl("decisions.md"),
      "design/characters/ember_knight/card.yaml": card,
      "design/characters/ember_knight/ref/turnaround.png": png,
    });
    git(repo, "init", "-q", "-b", "main");
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "init");

    const cardPath = "design/characters/ember_knight/card.yaml";
    expect((await check(repo, [cardPath], { git: true })).ok).toBe(true);

    writeFileSync(join(repo, cardPath), card.replace("height_px: 24", "height_px: 20"));
    const r = await check(repo, [cardPath], { git: true });
    expect(r.ok).toBe(false);
    expect(messages(r).join("\n")).toContain("approved spec changed without a decisions.md entry");

    // --changed finds it too.
    const rc = await specCheck({ cwd: repo, changed: true, schemasDir: SCHEMAS });
    expect(rc.files.map((f) => f.path)).toEqual([cardPath]);
    expect(rc.ok).toBe(false);

    writeFileSync(join(repo, "design/decisions.md"), tpl("decisions.md") + "\n### 2026-11-26 · characters/ember_knight/card.yaml\nHeight 24 → 20 px; approved by the human.\n");
    const ok = await check(repo, [cardPath], { git: true });
    expect(messages(ok)).toEqual([]);
  });

  test("--changed from a hub covers games/<g>, repos/<g> symlinks and paths in all three forms", async () => {
    const hub = scratch("hub", { ".workspace/manifest.json": "{}" });
    const game = scratch("hub/games/demo", { "design/01-loop.md": tpl("01-loop.md"), "game.config.json": tpl("game.config.json") });
    git(game, "init", "-q", "-b", "main");
    git(game, "add", "-A");
    git(game, "commit", "-q", "-m", "init");
    mkdirSync(join(hub, "repos"));
    symlinkSync(game, join(hub, "repos", "demo"));
    writeFileSync(join(game, "design", "card.yaml"), tpl("card.yaml").replace("format: card/v1", "format: card/v2"));

    const r = await specCheck({ cwd: hub, changed: true, root: hub, schemasDir: SCHEMAS });
    expect(r.files.map((f) => f.path)).toEqual(["games/demo/design/card.yaml"]);
    expect(r.ok).toBe(false);

    const viaLink = await specCheck({ cwd: hub, changed: true, root: "repos/demo", schemasDir: SCHEMAS });
    expect(viaLink.files.map((f) => f.path)).toEqual(["repos/demo/design/card.yaml"]);

    for (const p of [join(hub, "repos/demo/design/card.yaml"), join(hub, "games/demo/design/card.yaml")]) {
      expect(classifyGamePath(hub, p)).toEqual({ game: "demo", root: join(hub, "games", "demo"), rel: "design/card.yaml" });
    }
    expect(classifyGamePath(hub, join(hub, "repos/.worktrees/demo/GF-T1/src/x.ts"))).toEqual({
      game: "demo",
      root: join(hub, "repos/.worktrees/demo/GF-T1"),
      rel: "src/x.ts",
    });
    expect(classifyGamePath(hub, join(hub, "forge/templates/card.yaml"))).toBeNull();
  });
});

describe("hooks", () => {
  const BUN = process.execPath;
  let hub: string;
  let bin: string;

  beforeAll(() => {
    // A throwaway hub that borrows this checkout's kit and forge/ (schemas + hooks).
    hub = scratch("hook-hub", { ".workspace/manifest.json": "{}" });
    symlinkSync(join(HUB, "kit"), join(hub, "kit"));
    symlinkSync(join(HUB, "forge"), join(hub, "forge"));
    const game = scratch("hook-hub/games/demo", {
      "design/01-loop.md": tpl("01-loop.md"),
      "design/characters/hero/card.yaml": tpl("card.yaml").replace(/^\s*height_px:.*\n/m, ""),
      "src/main.ts": "export {};\n",
    });
    mkdirSync(join(hub, "repos"));
    symlinkSync(game, join(hub, "repos", "demo"));
    // PATH without awo: only bun, git and the system tools.
    bin = scratch("hook-bin", {});
    symlinkSync(BUN, join(bin, "bun"));
    const gitPath = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
    symlinkSync(gitPath, join(bin, "git"));
  });

  const runHook = (hook: string, input: object, env: Record<string, string> = {}) => {
    const r = spawnSync("bash", [join(HOOKS, hook)], {
      input: JSON.stringify(input),
      encoding: "utf8",
      env: { PATH: `${bin}:/usr/bin:/bin`, HOME: process.env.HOME ?? tmp, CLAUDE_PROJECT_DIR: hub, ...env },
    });
    return { code: r.status, stderr: r.stderr };
  };
  const edit = (p: string) => ({ hook_event_name: "PostToolUse", tool_name: "Edit", cwd: hub, tool_input: { file_path: p } });

  test("after-edit.sh exits 2 on a broken card (repos/, games/ and relative paths)", () => {
    for (const p of [join(hub, "repos/demo/design/characters/hero/card.yaml"), join(hub, "games/demo/design/characters/hero/card.yaml"), "repos/demo/design/characters/hero/card.yaml"]) {
      const r = runHook("after-edit.sh", edit(p));
      expect(r.code, p).toBe(2);
      expect(r.stderr).toContain("height_px");
    }
  });

  test("after-edit.sh passes a valid design file and ignores FORGE_HOOKS=off", () => {
    expect(runHook("after-edit.sh", edit(join(hub, "repos/demo/design/01-loop.md"))).code).toBe(0);
    expect(runHook("after-edit.sh", edit(join(hub, "repos/demo/design/characters/hero/card.yaml")), { FORGE_HOOKS: "off" }).code).toBe(0);
  });

  test("check-formats.sh blocks src/ edits without an approved teach-back", () => {
    const pre = (p: string) => ({ ...edit(p), hook_event_name: "PreToolUse" });
    const blocked = runHook("check-formats.sh", pre(join(hub, "repos/demo/src/main.ts")));
    expect(blocked.code).toBe(2);
    expect(blocked.stderr).toContain("teach-back");
    // A not-yet-existing file in a worktree is classified too.
    expect(runHook("check-formats.sh", pre(join(hub, "repos/.worktrees/demo/GF-T1/src/new/file.ts"))).code).toBe(2);
    // Design files and non-game files are never blocked.
    expect(runHook("check-formats.sh", pre(join(hub, "repos/demo/design/01-loop.md"))).code).toBe(0);
    expect(runHook("check-formats.sh", pre(join(hub, "forge/templates/card.yaml"))).code).toBe(0);
    expect(runHook("check-formats.sh", pre(join(hub, "repos/demo/src/main.ts")), { FORGE_HOOKS: "off" }).code).toBe(0);
  });

  test("check-formats.sh allows src/ edits while awo has a running task targeting the game", () => {
    const fakeBin = scratch("fake-awo-bin", {});
    const awo = join(fakeBin, "awo");
    writeFileSync(awo, `#!/bin/sh\nif [ "$1 $2" = "task list" ]; then echo '[{"id":"GF-T1","status":"running","targets":["demo"]}]'; exit 0; fi\nexit 1\n`);
    chmodSync(awo, 0o755);
    const pre = { ...edit(join(hub, "games/demo/src/main.ts")), hook_event_name: "PreToolUse" };
    expect(runHook("check-formats.sh", pre, { PATH: `${fakeBin}:${bin}:/usr/bin:/bin` }).code).toBe(0);
    writeFileSync(awo, `#!/bin/sh\nif [ "$1 $2" = "task list" ]; then echo '[{"id":"GF-T2","status":"running","targets":["other"]}]'; exit 0; fi\nif [ "$1 $2" = "req show" ]; then echo '{"id":"GF-R3","status":"proposed"}'; exit 0; fi\nexit 1\n`);
    expect(runHook("check-formats.sh", pre, { PATH: `${fakeBin}:${bin}:/usr/bin:/bin` }).code).toBe(2);
    // active.json fallback is verified through awo req show.
    mkdirSync(join(hub, "games/demo/.forge"), { recursive: true });
    writeFileSync(join(hub, "games/demo/.forge/active.json"), JSON.stringify({ requirement: "GF-R3", teachBack: "approved" }));
    expect(runHook("check-formats.sh", pre, { PATH: `${fakeBin}:${bin}:/usr/bin:/bin` }).code).toBe(2);
    writeFileSync(awo, `#!/bin/sh\nif [ "$1 $2" = "task list" ]; then echo '[]'; exit 0; fi\nif [ "$1 $2" = "req show" ]; then echo '{"id":"GF-R3","status":"approved"}'; exit 0; fi\nexit 1\n`);
    expect(runHook("check-formats.sh", pre, { PATH: `${fakeBin}:${bin}:/usr/bin:/bin` }).code).toBe(0);
    // Without awo installed, active.json's own teachBack is trusted.
    expect(runHook("check-formats.sh", pre).code).toBe(0);
    rmSync(join(hub, "games/demo/.forge"), { recursive: true });
  });

  test("before-done.sh exits 0 at once when stop_hook_active is true", () => {
    expect(runHook("before-done.sh", { hook_event_name: "Stop", stop_hook_active: true }).code).toBe(0);
  });
});
