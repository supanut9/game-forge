import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Img, type RGBA, alphaBBox, createImg, fillRect, hex, readPng, writePng } from "../src/review/image.ts";
import { modelReview } from "../src/checks/model-review.ts";
import { animReview } from "../src/checks/anim-review.ts";
import { prepareReview } from "../src/review/prepare.ts";
import { applyFeedback } from "../src/review/apply.ts";
import { checkManifest, sha256File } from "../src/assets/manifest.ts";
import { importCandidate, recordAsset } from "../src/assets/import.ts";
import { run as runReview } from "../src/cli/commands/review.ts";
import { run as runAsset } from "../src/cli/commands/asset.ts";
import { run as runModel } from "../src/cli/commands/model-review.ts";
import { run as runLineup } from "../src/cli/commands/lineup.ts";
import { disclosureMarkdown } from "../src/cli/commands/disclosure.ts";

const tmpRoots: string[] = [];
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), "gf-review-"));
  tmpRoots.push(d);
  return d;
}
afterAll(() => {
  for (const d of tmpRoots) rmSync(d, { recursive: true, force: true });
});

const STEEL = hex("#4a6fa5"), SKIN = hex("#f2c9a0"), BLADE = hex("#d8dee9"), BELT = hex("#e0662d");
const PALETTE = { hero: { steel: "#4a6fa5", skin: "#f2c9a0", blade: "#d8dee9", belt: "#e0662d" } };

/** A 32×48 rectangle knight standing on row 45; the sword is 4px wide and tall (top y=2) or short (top y=26). */
function knight(sword: "tall" | "short", opts: { offColor?: RGBA } = {}): Img {
  const img = createImg(32, 48);
  fillRect(img, 12, 24, 8, 22, STEEL); // body y 24..45
  fillRect(img, 12, 34, 8, 2, BELT);
  fillRect(img, 11, 16, 10, 8, opts.offColor ?? SKIN); // head y 16..23
  const top = sword === "tall" ? 2 : 26;
  fillRect(img, 22, top, 4, 41 - top, BLADE); // blade down to y 40
  return img;
}

function asset(sword: "tall" | "short", card = "visual:\n  height_px: 44\n  palette: style/palette.json#hero\n  silhouette_min_match: 0.85\n  views: [front, side]\n"): string {
  const root = tmp();
  const dir = join(root, "design", "characters", "ember-knight");
  mkdirSync(join(root, "design", "style"), { recursive: true });
  writeFileSync(join(root, "design", "style", "palette.json"), JSON.stringify(PALETTE));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "card.yaml"), `id: ember_knight\nstatus: approved\n${card}`);
  for (const v of ["front", "side"]) {
    writePng(join(dir, "ref", `${v}.png`), knight("tall"));
    writePng(join(dir, "review", "build", `${v}.png`), knight(sword));
  }
  return dir;
}

const byName = (checks: { name: string }[], n: string) => checks.find((c) => c.name === n) as { name: string; status: string; detail: string };

describe("model-review", () => {
  test("identical build passes silhouette, height, palette and pivot", () => {
    const dir = asset("tall");
    const r = modelReview({ assetDir: dir });
    expect(byName(r.checks, "Silhouette match, front").status).toBe("pass");
    expect(byName(r.checks, "Silhouette match, front").detail).toContain("1.00");
    expect(byName(r.checks, "Height").status).toBe("pass");
    expect(byName(r.checks, "Palette").status).toBe("pass");
    expect(byName(r.checks, "Pivot").status).toBe("pass");
    expect(byName(r.checks, "Readable at game size").status).toBe("needs_you");
    expect(r.checks.some((c) => c.status === "fail")).toBe(false);
    for (const f of ["compare.png", "silhouette-diff.png", "checks.json", "in-game.todo.md"]) expect(existsSync(join(dir, "review", f))).toBe(true);
    const cmp = readPng(join(dir, "review", "compare.png"));
    expect(cmp.width).toBeGreaterThan(2 * 32);
    expect(JSON.parse(readFileSync(join(dir, "review", "checks.json"), "utf8"))).toEqual(r.checks);
  });

  test("short sword fails the silhouette match and the height check", () => {
    const dir = asset("short");
    const r = modelReview({ assetDir: dir });
    const s = byName(r.checks, "Silhouette match, front");
    expect(s.status).toBe("fail");
    expect(r.views[0]!.match!).toBeLessThan(0.85);
    expect(s.detail).toContain("shorter than ref");
    const h = byName(r.checks, "Height");
    expect(h.status).toBe("fail");
    expect(h.detail).toContain("30px");
  });

  test("height check is ±1px against visual.height_px", () => {
    expect(byName(modelReview({ assetDir: asset("tall", "visual:\n  height_px: 45\n  views: [front]\n") }).checks, "Height").status).toBe("pass");
    expect(byName(modelReview({ assetDir: asset("tall", "visual:\n  height_px: 46\n  views: [front]\n") }).checks, "Height").status).toBe("fail");
    expect(byName(modelReview({ assetDir: asset("tall", "visual:\n  height_px: 22\n  render_scale: 2\n  views: [front]\n") }).checks, "Height").status).toBe("pass");
  });

  test("off-palette pixels fail the palette check", () => {
    const dir = asset("tall");
    writePng(join(dir, "review", "build", "front.png"), knight("tall", { offColor: hex("#00ff00") }));
    const p = byName(modelReview({ assetDir: dir }).checks, "Palette");
    expect(p.status).toBe("fail");
    expect(p.detail).toContain("1 colors outside palette");
  });

  test("forge model-review exits 1 on a failing build and 0 on a passing one", async () => {
    const log = console.log;
    console.log = () => {};
    try {
      expect(await runModel([asset("short")], { cwd: "/" })).toBe(1);
      expect(await runModel([asset("tall")], { cwd: "/" })).toBe(0);
    } finally {
      console.log = log;
    }
  });
});

// ---------- animation ----------

function animAsset(frames: Img[], spec: string): string {
  const dir = tmp();
  writeFileSync(join(dir, "anim.yaml"), `format: anim/v1\nanimations:\n${spec}`);
  frames.forEach((f, i) => writePng(join(dir, "review", "anim", "idle", `idle_${i + 1}.png`), f));
  return dir;
}

/** body bobbing by `bob[i]` px, plus a 4px-wide arm at x offset `arm[i]`. */
function frame(bob: number, arm: number): Img {
  const img = createImg(24, 32);
  fillRect(img, 8, 10 + bob, 8, 22 - bob, STEEL); // feet stay on row 31
  fillRect(img, 2 + arm, 14, 4, 3, SKIN);
  return img;
}

describe("anim-review", () => {
  test("a clean loop passes seam, frame count, size and feet checks", () => {
    const bob = [0, 1, 2, 2, 1, 0];
    const dir = animAsset(bob.map((b) => frame(b, 0)), "  - { name: idle, frames: 6, fps: 8, loop: true }\n");
    const r = animReview({ assetDir: dir, anim: "idle" });
    expect(byName(r.checks, "Frame count").status).toBe("pass");
    expect(byName(r.checks, "Loop seam").status).toBe("pass");
    expect(byName(r.checks, "Size steady").status).toBe("pass");
    expect(byName(r.checks, "Feet don't slide").status).toBe("pass");
    for (const f of ["idle.strip.png", "idle.onion.png", "idle.checks.json"]) expect(existsSync(join(dir, "review", "anim", f))).toBe(true);
    const strip = readPng(join(dir, "review", "anim", "idle.strip.png"));
    expect(strip.width % 6).toBe(0);
  });

  test("a popping loop seam fails", () => {
    const dir = animAsset([0, 1, 2, 3, 4, 5].map((a) => frame(0, a)), "  - { name: idle, frames: 6, fps: 8, loop: true }\n");
    const r = animReview({ assetDir: dir, anim: "idle" });
    expect(byName(r.checks, "Loop seam").status).toBe("fail");
    expect(r.metrics.seam!).toBeGreaterThan(r.metrics.diffs[0]! * 2);
  });

  test("wrong frame count and sliding feet fail", () => {
    const frames = [0, 2, 4, 6].map((dx) => {
      const img = createImg(24, 32);
      fillRect(img, 4 + dx, 10, 8, 22, STEEL);
      return img;
    });
    const dir = animAsset(frames, "  - { name: idle, frames: 6, fps: 8, loop: true }\n");
    const r = animReview({ assetDir: dir, anim: "idle" });
    expect(byName(r.checks, "Frame count").status).toBe("fail");
    expect(byName(r.checks, "Feet don't slide").status).toBe("fail");
  });

  test("a strip is split by the spec frame count", () => {
    const dir = tmp();
    writeFileSync(join(dir, "anim.yaml"), "animations:\n  - { name: run, frames: 3, fps: 12, loop: false }\n");
    const strip = createImg(72, 32);
    for (let i = 0; i < 3; i++) fillRect(strip, i * 24 + 8, 10, 8, 22, STEEL);
    writePng(join(dir, "run.png"), strip);
    const r = animReview({ assetDir: dir, anim: "run" });
    expect(r.frames).toBe(3);
    expect(byName(r.checks, "Loop seam").detail).toContain("one-shot");
  });
});

// ---------- review prepare / apply ----------

function reviewAsset(): string {
  const dir = asset("tall");
  modelReview({ assetDir: dir });
  writeFileSync(join(dir, "readback.md"), "---\nformat: readback/v1\nasset: ember-knight\n---\nRound helmet, oversized sword.\n");
  writeFileSync(join(dir, "review", "idle.strip.png"), readFileSync(join(dir, "review", "compare.png")));
  writeFileSync(join(dir, "review", "jump-a.wav"), "RIFF");
  writeFileSync(join(dir, "review", "jump-b.wav"), "RIFF");
  writeFileSync(
    join(dir, "review", "review.yaml"),
    `format: review/v1
asset: ember-knight
title: Ember Knight
kind: character
version: 2
agentNote: |
  Sword lengthened to match the ref.
images:
  - { key: compare, label: Comparison sheet, file: compare.png }
  - { key: idle, label: Idle, file: idle.strip.png, kind: strip, frames: 6, fps: 8 }
  - key: jump
    label: Jump sound
    kind: audio
    options:
      - { label: A, file: jump-a.wav }
      - { label: B, file: jump-b.wav }
checks:
  - { name: Style score, detail: "4.2 / 5", status: pass }
`,
  );
  return dir;
}

describe("review prepare", () => {
  test("writes post.json with the desk doc shape and lists uploads", () => {
    const dir = reviewAsset();
    const r = prepareReview(dir, new Date("2026-11-26T10:00:00Z"));
    expect(r.errors).toEqual([]);
    expect(r.docId).toBe("ember-knight-v2");
    const post = JSON.parse(readFileSync(join(dir, "review", "post.json"), "utf8"));
    expect(post).toMatchObject({
      format: "review/v1",
      asset: "ember-knight",
      kind: "character",
      version: 2,
      status: "waiting",
      postedAt: "2026-11-26T10:00:00.000Z",
      feedback: null,
      previousVersion: "ember-knight-v1",
      readback: "Round helmet, oversized sword.",
    });
    expect(post.images[0]).toEqual({ key: "compare", label: "Comparison sheet", kind: "image", file: "review/compare.png" });
    expect(post.images[1]).toMatchObject({ kind: "strip", frames: 6, fps: 8 });
    expect(post.images[2].options.map((o: { label: string }) => o.label)).toEqual(["A", "B"]);
    const names = post.checks.map((c: { name: string }) => c.name);
    expect(names).toContain("Style score");
    expect(names).toContain("Silhouette match, front");
    expect(r.uploads.map((u) => u.file)).toEqual(["review/compare.png", "review/idle.strip.png", "review/jump-a.wav", "review/jump-b.wav"]);
    expect(r.uploads[2]!.contentType).toBe("audio/wav");
  });

  test("missing files and bad fields are reported and nothing is written", () => {
    const dir = reviewAsset();
    const y = join(dir, "review", "review.yaml");
    writeFileSync(y, readFileSync(y, "utf8").replace("file: compare.png", "file: nope.png").replace("kind: character", "kind: hero"));
    const r = prepareReview(dir);
    expect(r.errors.some((e) => e.includes("nope.png"))).toBe(true);
    expect(r.errors.some((e) => e.startsWith("kind"))).toBe(true);
    expect(existsSync(join(dir, "review", "post.json"))).toBe(false);
  });

  test("forge review prepare prints the doc id", async () => {
    const dir = reviewAsset();
    const out: string[] = [];
    const log = console.log;
    console.log = (s: string) => out.push(s);
    try {
      expect(await runReview(["prepare", dir], { cwd: "/" })).toBe(0);
    } finally {
      console.log = log;
    }
    expect(out.join("\n")).toContain("ember-knight-v2");
  });
});

const FEEDBACK = {
  decision: "changes",
  comment: "Sword still reads short at 1x.",
  at: "2026-11-26T11:00:00.000Z",
  by: "u_123",
  coords: "pts and bbox are normalized 0-1 from the image's top-left",
  marks: [
    { n: 2, image: "compare", mark: "arrow", type: "color", note: "Belt should be ember orange.", region: "middle-center", bbox: [0.4, 0.5, 0.1, 0.05], pts: [[0.4, 0.5], [0.5, 0.55]] },
    { n: 1, image: "compare", mark: "circle", type: "shape", note: "Blade about 35% too short.", region: "top-right", bbox: [0.6, 0.1, 0.2, 0.3], pts: [[0.6, 0.1], [0.8, 0.4]] },
  ],
  markedImages: { compare: "0123456789abcdef0123456789abcdef" },
  choices: { jump: "B" },
};

describe("review apply", () => {
  test("writes a numbered fix list from markup/v1 feedback", async () => {
    const dir = reviewAsset();
    prepareReview(dir);
    writeFileSync(join(dir, "review", "feedback.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(dir, "review", "post.json"), "utf8")), feedback: FEEDBACK }));
    const out: string[] = [];
    const log = console.log;
    console.log = (s: string) => out.push(s);
    try {
      expect(await runReview(["apply", dir], { cwd: "/" })).toBe(0);
    } finally {
      console.log = log;
    }
    expect(out[0]).toBe("changes requested: 2 fixes");
    const md = readFileSync(join(dir, "review", "fixes.md"), "utf8");
    expect(md).toContain("# Fixes · ember-knight v2");
    expect(md).toContain("changes requested");
    expect(md).toContain("Sword still reads short at 1x.");
    expect(md).toMatch(/1\. \*\*shape\*\* on Comparison sheet \(`compare`\) · top-right · circle · bbox x=0.6 y=0.1 w=0.2 h=0.3\n   Blade about 35% too short\./);
    expect(md.indexOf("1. **shape**")).toBeLessThan(md.indexOf("2. **color**"));
    expect(md).toContain("Jump sound (`jump`): **B**");
    expect(md).toContain("0123456789abcdef0123456789abcdef");
  });

  test("approval prints approved; invalid feedback exits 1", async () => {
    const dir = reviewAsset();
    writeFileSync(join(dir, "review", "feedback.json"), JSON.stringify({ ...FEEDBACK, decision: "approve", marks: [] }));
    const out: string[] = [];
    const log = console.log, err = console.error;
    console.log = (s: string) => out.push(s);
    console.error = () => {};
    try {
      expect(await runReview(["apply", dir], { cwd: "/" })).toBe(0);
      expect(out[0]).toBe("approved");
      writeFileSync(join(dir, "review", "feedback.json"), JSON.stringify({ ...FEEDBACK, decision: "maybe", marks: [{ n: 1 }] }));
      expect(await runReview(["apply", dir], { cwd: "/" })).toBe(1);
    } finally {
      console.log = log;
      console.error = err;
    }
    expect(applyFeedback(dir).errors.length).toBeGreaterThan(2);
  });
});

// ---------- assets ----------

function game(): string {
  const root = tmp();
  mkdirSync(join(root, "assets", "processed", "ember-knight"), { recursive: true });
  mkdirSync(join(root, ".forge-cache", "ember-knight"), { recursive: true });
  writePng(join(root, ".forge-cache", "ember-knight", "cand-3.png"), knight("tall"));
  return root;
}

describe("asset manifest", () => {
  test("import copies from .forge-cache and records sha256; check passes when complete", () => {
    const root = game();
    const r = importCandidate(root, root, "ember-knight/cand-3.png", "processed/ember-knight/idle.png", {
      source: "ai", tool: "toolX", model: "m-1", prompt: "small knight", seed: 41872, refs: ["anchors/hero-key.png"],
      licence: "commercial ok (terms checked 2026-11-26)", approved: "desk:ember-knight-v4", spec: "design/characters/ember-knight/card.yaml",
    });
    expect(r.errors).toEqual([]);
    expect(r.entry.disclosure).toBe("pre-generated");
    expect(r.entry.sha256).toBe(sha256File(join(root, "assets", "processed", "ember-knight", "idle.png")));
    const m = JSON.parse(readFileSync(join(root, "assets", "manifest.json"), "utf8"));
    expect(m.format).toBe("manifest/v1");
    expect(m.entries[0].file).toBe("processed/ember-knight/idle.png");
    expect(checkManifest(root).ok).toBe(true);
  });

  test("check catches a missing licence, an unrecorded file and a changed file", async () => {
    const root = game();
    const f = join(root, "assets", "processed", "ember-knight", "idle.png");
    writePng(f, knight("tall"));
    expect(recordAsset(root, f, { source: "hand", approved: "desk:ember-knight-v4" }).errors).toEqual([]);
    let c = checkManifest(root);
    expect(c.ok).toBe(false);
    expect(c.errors).toContain("processed/ember-knight/idle.png: missing licence");

    writePng(join(root, "assets", "processed", "ember-knight", "run.png"), knight("short"));
    writePng(f, knight("short"));
    c = checkManifest(root);
    expect(c.errors.some((e) => e.startsWith("processed/ember-knight/run.png: no manifest entry"))).toBe(true);
    expect(c.errors.some((e) => e.includes("sha256 does not match"))).toBe(true);

    const err = console.error;
    console.error = () => {};
    try {
      expect(await runAsset(["check"], { cwd: root })).toBe(1);
    } finally {
      console.error = err;
    }
  });

  test("AI assets need a tool and cannot be disclosure none", () => {
    const root = game();
    const f = join(root, "assets", "processed", "x.png");
    writePng(f, knight("tall"));
    const r = recordAsset(root, f, { source: "ai", disclosure: "none", licence: "ok", approved: "desk:x" });
    expect(r.errors.some((e) => e.includes("needs tool"))).toBe(true);
    expect(r.errors.some((e) => e.includes("must be disclosed"))).toBe(true);
  });

  test("disclosure draft groups AI content by type", () => {
    const sha = "0".repeat(64);
    const md = disclosureMarkdown(
      [
        { file: "processed/a.png", source: "ai", tool: "ArtTool", model: "v2", disclosure: "pre-generated", sha256: sha, licence: "ok", approved: "desk:a-v1" },
        { file: "processed/b.wav", source: "ai", tool: "SfxTool", disclosure: "pre-generated", sha256: sha, approved: "desk:b-v1" },
        { file: "processed/c.png", source: "hand", disclosure: "none", sha256: sha, licence: "own", approved: "me" },
      ],
      "Ember",
      "2026-11-26",
    );
    expect(md).toContain("### Art and sprites (1 file)");
    expect(md).toContain("Tools: ArtTool / v2");
    expect(md).toContain("### Sound effects and music (1 file)");
    expect(md).toContain("`processed/b.wav`: no licence");
    expect(md).not.toContain("processed/c.png");
  });
});

describe("lineup", () => {
  test("composes the cast on one ground line", async () => {
    const root = tmp();
    writePng(join(root, "design", "characters", "knight", "review", "build", "front.png"), knight("tall"));
    writePng(join(root, "design", "characters", "squire", "ref", "front.png"), knight("short"));
    const log = console.log;
    console.log = () => {};
    try {
      expect(await runLineup([], { cwd: root })).toBe(0);
    } finally {
      console.log = log;
    }
    const img = readPng(join(root, "design", "lineup.png"));
    expect(alphaBBox(img)).not.toBeNull();
    expect(img.width).toBeGreaterThan(64);
  });
});
