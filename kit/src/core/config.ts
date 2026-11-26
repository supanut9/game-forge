// game.config.json (game-config/v1): load, apply defaults, validate with fix-it messages.

export interface GameConfigFields {
  format: "game-config/v1";
  name: string;
  engine: "phaser" | "godot";
  adapter: "ts-core" | "godot";
  entry: string;
  data: string;
  kit: string;
  modules: { story: boolean; voice: boolean; [k: string]: boolean };
  reviewDesk: string;
  capabilities: string[];
  dev: string;
  build: string;
  web: { port: number; dist?: string };
  sweep?: { seeds: number; maxFrames: number };
}

/** game.config.json after defaults; unknown extra keys are kept. */
export interface GameConfig extends GameConfigFields {
  [k: string]: unknown;
}

export interface LoadedConfig {
  /** Absolute game root (folder that holds game.config.json). */
  root: string;
  /** Absolute path of game.config.json. */
  path: string;
  config: GameConfig;
}

export const CONFIG_FILE = "game.config.json";

export const CONFIG_DEFAULTS: Omit<GameConfigFields, "name"> = {
  format: "game-config/v1",
  engine: "phaser",
  adapter: "ts-core",
  entry: "src/core/index.ts",
  data: "data",
  kit: "^1.0.0",
  modules: { story: false, voice: false },
  reviewDesk: "",
  capabilities: [],
  dev: "bun run dev",
  build: "bun run build",
  web: { port: 5173 },
};

export const SWEEP_DEFAULTS = { seeds: 200, maxFrames: 3600 };

export class GameConfigError extends Error {
  constructor(
    public readonly file: string,
    public readonly problems: string[],
  ) {
    super(`${file} has ${problems.length} problem(s):\n${problems.map((p) => `  - ${p}`).join("\n")}`);
    this.name = "GameConfigError";
  }
}

/** Walk up from `start` until a folder containing game.config.json is found. */
export async function findGameRoot(start: string): Promise<string | null> {
  const fs = await import("node:fs");
  const path = await import("node:path");
  let dir = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(dir, CONFIG_FILE))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** Validate a parsed config object; returns the config with defaults applied, or throws GameConfigError. */
export function normalizeGameConfig(raw: unknown, file = CONFIG_FILE): GameConfig {
  const problems: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new GameConfigError(file, ["top level must be a JSON object"]);
  const o = raw as Record<string, any>;
  const str = (k: string) => {
    if (o[k] !== undefined && typeof o[k] !== "string") problems.push(`"${k}" must be a string (got ${JSON.stringify(o[k])})`);
  };

  if (o.format === undefined) problems.push(`missing "format". Fix: add "format": "game-config/v1"`);
  else if (o.format !== "game-config/v1") problems.push(`"format" must be "game-config/v1" (got ${JSON.stringify(o.format)})`);
  if (typeof o.name !== "string" || !o.name.trim()) problems.push(`missing "name". Fix: add "name": "<game id, e.g. my-game>"`);
  if (o.engine !== undefined && o.engine !== "phaser" && o.engine !== "godot")
    problems.push(`"engine" must be "phaser" or "godot" (got ${JSON.stringify(o.engine)})`);
  if (o.adapter !== undefined && o.adapter !== "ts-core" && o.adapter !== "godot")
    problems.push(`"adapter" must be "ts-core" or "godot" (got ${JSON.stringify(o.adapter)})`);
  for (const k of ["entry", "data", "kit", "reviewDesk", "dev", "build"]) str(k);
  if (typeof o.entry === "string" && !/\.(ts|js|mjs|mts)$/.test(o.entry))
    problems.push(`"entry" must point at a .ts/.js module that default-exports the GameDefinition (got "${o.entry}")`);
  if (o.modules !== undefined) {
    if (typeof o.modules !== "object" || o.modules === null || Array.isArray(o.modules)) problems.push(`"modules" must be an object like { "story": false, "voice": false }`);
    else for (const [k, v] of Object.entries(o.modules)) if (typeof v !== "boolean") problems.push(`"modules.${k}" must be true or false (got ${JSON.stringify(v)})`);
  }
  if (o.capabilities !== undefined && (!Array.isArray(o.capabilities) || o.capabilities.some((c: unknown) => typeof c !== "string")))
    problems.push(`"capabilities" must be an array of strings`);
  if (o.web !== undefined) {
    if (typeof o.web !== "object" || o.web === null) problems.push(`"web" must be an object like { "port": 5173 }`);
    else {
      if (o.web.port !== undefined && (!Number.isInteger(o.web.port) || o.web.port < 1 || o.web.port > 65535))
        problems.push(`"web.port" must be an integer 1-65535 (got ${JSON.stringify(o.web.port)})`);
      if (o.web.dist !== undefined && typeof o.web.dist !== "string") problems.push(`"web.dist" must be a folder path string (default "dist")`);
    }
  }
  if (o.sweep !== undefined) {
    if (typeof o.sweep !== "object" || o.sweep === null) problems.push(`"sweep" must be an object like { "seeds": 200, "maxFrames": 3600 }`);
    else
      for (const k of ["seeds", "maxFrames"])
        if (o.sweep[k] !== undefined && (!Number.isInteger(o.sweep[k]) || o.sweep[k] < 1))
          problems.push(`"sweep.${k}" must be a positive integer (got ${JSON.stringify(o.sweep[k])})`);
  }
  if (problems.length) throw new GameConfigError(file, problems);

  return {
    ...CONFIG_DEFAULTS,
    ...o,
    modules: { ...CONFIG_DEFAULTS.modules, ...((o.modules ?? {}) as Record<string, boolean>) },
    capabilities: o.capabilities ?? [],
    web: { ...CONFIG_DEFAULTS.web, ...((o.web ?? {}) as Record<string, unknown>) },
    sweep: o.sweep ? { ...SWEEP_DEFAULTS, ...o.sweep } : undefined,
  } as GameConfig;
}

/** Find the game root from `cwd` (walking up) and load + validate its game.config.json. */
export async function loadGameConfig(cwd: string): Promise<LoadedConfig> {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const root = await findGameRoot(cwd);
  if (!root) {
    throw new GameConfigError(CONFIG_FILE, [
      `no ${CONFIG_FILE} found in ${path.resolve(cwd)} or any parent folder. Fix: run this inside a game folder (repos/<game>/) or create ${CONFIG_FILE} from forge/templates.`,
    ]);
  }
  const file = path.join(root, CONFIG_FILE);
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    throw new GameConfigError(file, [`not valid JSON: ${(e as Error).message}`]);
  }
  return { root, path: file, config: normalizeGameConfig(raw, file) };
}
