import type { GameData } from "./types.ts";

const DATA_EXT = /\.(json|ya?ml)$/i;

/**
 * Load every *.json / *.yaml / *.yml under `dir`, keyed by basename without extension.
 * Subdirectories become nested keys: data/levels/flat.yaml → data.levels.flat.
 * Returns {} when the directory does not exist. Node/Bun only (uses the filesystem lazily so
 * browser bundles that import the core barrel do not break).
 */
export async function loadGameData(dir: string): Promise<GameData> {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { parse: parseYaml } = await import("yaml");
  if (!fs.existsSync(dir)) return {};
  if (!fs.statSync(dir).isDirectory()) throw new Error(`data path ${dir} is not a directory. Fix: point "data" in game.config.json at a folder.`);

  const walk = (d: string): GameData => {
    const out: GameData = {};
    for (const name of fs.readdirSync(d).sort()) {
      if (name.startsWith(".")) continue;
      const full = path.join(d, name);
      if (fs.statSync(full).isDirectory()) {
        if (name in out) throw new Error(`data key "${name}" is defined twice in ${d} (a file and a folder). Fix: rename one.`);
        out[name] = walk(full);
        continue;
      }
      if (!DATA_EXT.test(name)) continue;
      const key = name.replace(DATA_EXT, "");
      const text = fs.readFileSync(full, "utf8");
      let value: unknown;
      try {
        value = /\.json$/i.test(name) ? JSON.parse(text) : parseYaml(text);
      } catch (e) {
        throw new Error(`data file ${full} is not valid ${/\.json$/i.test(name) ? "JSON" : "YAML"}: ${(e as Error).message}`);
      }
      if (key in out) {
        throw new Error(`data key "${key}" is defined twice in ${d} (e.g. ${key}.json and ${key}.yaml, or a file and a folder). Fix: keep one.`);
      }
      out[key] = value;
    }
    return out;
  };
  return walk(dir);
}
