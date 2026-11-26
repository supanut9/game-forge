import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The kit package root (folder holding the kit's package.json). */
export function kitRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
}

/** Walk up from `from` to the awo hub (folder with .workspace/manifest.json). */
export function findHub(from: string): string | null {
  let dir = resolve(from);
  for (;;) {
    if (existsSync(join(dir, ".workspace", "manifest.json"))) return dir;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/**
 * Where pack files (forge/templates, forge/schemas, forge/game-skeletons, rules/ …) are read from:
 * the hub itself when it has them (developing the template, or an up-to-date workspace),
 * otherwise the copy shipped inside the npm package at kit/pack/.
 */
export function packDir(hub: string | null): string {
  if (hub && existsSync(join(hub, "forge", "game-skeletons"))) return hub;
  const shipped = join(kitRoot(), "pack");
  if (existsSync(join(shipped, "forge"))) return shipped;
  if (hub) return hub;
  throw new Error("Game Forge pack files not found. Reinstall @supanut9/game-forge-kit.");
}
