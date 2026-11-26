import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { syncPack } from "../src/pack/sync.ts";

function put(root: string, path: string, text: string) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

function makePack(root: string, files: Record<string, string>, version = "1.0.0") {
  for (const [p, t] of Object.entries(files)) put(root, p, t);
  put(root, "pack.json", JSON.stringify({ version, files: Object.keys(files).map((path) => ({ path })) }));
}

describe("forge pack sync", () => {
  test("adds, updates untouched files, keeps your edits, merges and flags conflicts", () => {
    const hub = mkdtempSync(join(tmpdir(), "gf-hub-"));
    const v1 = mkdtempSync(join(tmpdir(), "gf-pack1-"));
    const v2 = mkdtempSync(join(tmpdir(), "gf-pack2-"));
    makePack(v1, {
      "rules/a.md": "a1\n",
      "rules/b.md": "line1\nline2\nline3\n",
      "rules/c.md": "x\ny\nz\n",
      "rules/d.md": "same\n",
    });
    const first = syncPack(hub, { packRoot: v1 });
    expect(first.every((r) => r.action === "add")).toBe(true);

    // You edit b (bottom line) and c (middle line); the pack edits a, b (top line), c (middle line).
    put(hub, "rules/b.md", "line1\nline2\nline3 yours\n");
    put(hub, "rules/c.md", "x\ny yours\nz\n");
    makePack(v2, {
      "rules/a.md": "a2\n",
      "rules/b.md": "line1 pack\nline2\nline3\n",
      "rules/c.md": "x\ny pack\nz\n",
      "rules/d.md": "same\n",
      "rules/e.md": "new\n",
    }, "1.1.0");

    const dry = syncPack(hub, { packRoot: v2, dryRun: true });
    expect(readFileSync(join(hub, "rules/a.md"), "utf8")).toBe("a1\n");
    expect(dry.find((r) => r.path === "rules/a.md")?.action).toBe("update");

    const res = Object.fromEntries(syncPack(hub, { packRoot: v2 }).map((r) => [r.path, r.action]));
    expect(res["rules/a.md"]).toBe("update");
    expect(res["rules/b.md"]).toBe("merged");
    expect(res["rules/c.md"]).toBe("conflict");
    expect(res["rules/d.md"]).toBe("same");
    expect(res["rules/e.md"]).toBe("add");
    expect(readFileSync(join(hub, "rules/a.md"), "utf8")).toBe("a2\n");
    expect(readFileSync(join(hub, "rules/b.md"), "utf8")).toBe("line1 pack\nline2\nline3 yours\n");
    expect(readFileSync(join(hub, "rules/c.md"), "utf8")).toContain("<<<<<<< yours");
    expect(JSON.parse(readFileSync(join(hub, ".forge/pack.json"), "utf8")).packVersion).toBe("1.1.0");
  });
});
