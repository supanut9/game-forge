// Node/Bun-only helpers for CLI commands and checks: load the game from game.config.json, parse flags,
// run shell commands. Not exported from the browser-safe barrels.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadGameConfig, type GameConfig, type LoadedConfig } from "../../core/config.ts";
import { loadGameData } from "../../core/data.ts";
import type { GameData, GameDefinition } from "../../core/types.ts";
import { createHeadless, validateDefinition, type HeadlessGame } from "./index.ts";

export interface LoadedGame extends LoadedConfig {
  def: GameDefinition;
  data: GameData;
  /** Create a fresh headless instance (each call is independent). */
  create(o?: { seed?: number; level?: string }): HeadlessGame;
}

/** Load game.config.json (walking up from cwd), the data folder and the entry GameDefinition. */
export async function loadGame(cwd: string): Promise<LoadedGame> {
  const loaded = await loadGameConfig(cwd);
  const { root, config } = loaded;
  if (config.adapter !== "ts-core") {
    throw new Error(`adapter "${config.adapter}" is not supported by headless commands yet (only "ts-core"). Fix: set "adapter": "ts-core" in game.config.json or use the engine's own tooling.`);
  }
  const entry = isAbsolute(config.entry) ? config.entry : join(root, config.entry);
  if (!existsSync(entry)) {
    throw new Error(`game entry ${entry} does not exist. Fix: create it (default-export the GameDefinition) or point "entry" in game.config.json at the right file.`);
  }
  let mod: Record<string, unknown>;
  try {
    mod = await import(pathToFileURL(entry).href);
  } catch (e) {
    throw new Error(`failed to import game entry ${entry}: ${(e as Error).message}`);
  }
  const def = (mod.default ?? mod.game) as GameDefinition;
  const problems = validateDefinition(def);
  if (problems.length) throw new Error(`${entry}: ${problems.join("; ")}`);
  const data = await loadGameData(join(root, config.data));
  return { ...loaded, def, data, create: (o = {}) => createHeadless(def, { data, seed: o.seed, level: o.level }) };
}

export interface ParsedArgs {
  _: string[];
  flags: Record<string, string | boolean>;
}

/**
 * Small flag parser: `--k v`, `--k=v`, booleans listed in `booleans`. Unknown flags throw with the valid list.
 */
export function parseArgs(args: string[], spec: { booleans?: string[]; strings?: string[] }): ParsedArgs {
  const booleans = new Set(spec.booleans ?? []);
  const strings = new Set(spec.strings ?? []);
  const out: ParsedArgs = { _: [], flags: {} };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--") {
      out._.push(...args.slice(i + 1));
      break;
    }
    if (!a.startsWith("--") || a === "--") {
      out._.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    const key = a.slice(2, eq === -1 ? undefined : eq);
    if (booleans.has(key)) {
      out.flags[key] = eq === -1 ? true : a.slice(eq + 1) !== "false";
    } else if (strings.has(key)) {
      const v = eq === -1 ? args[++i] : a.slice(eq + 1);
      if (v === undefined) throw new UsageError(`--${key} needs a value`);
      out.flags[key] = v;
    } else {
      const valid = [...booleans, ...strings].map((k) => `--${k}`).join(", ") || "(none)";
      throw new UsageError(`unknown option --${key}. Valid options: ${valid}`);
    }
  }
  return out;
}

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

export function intFlag(flags: ParsedArgs["flags"], key: string, fallback: number): number {
  const v = flags[key];
  if (v === undefined) return fallback;
  const n = Number(v);
  if (!Number.isInteger(n)) throw new UsageError(`--${key} must be an integer (got ${JSON.stringify(v)})`);
  return n;
}

export function jsonFlag<T = unknown>(flags: ParsedArgs["flags"], key: string): T | undefined {
  const v = flags[key];
  if (v === undefined) return undefined;
  try {
    return JSON.parse(String(v)) as T;
  } catch (e) {
    throw new UsageError(`--${key} must be JSON, e.g. --${key} '{"right":true}' (${(e as Error).message})`);
  }
}

export interface ShellResult {
  ok: boolean;
  status: number | null;
  stdout: string;
  stderr: string;
  /** Set when the process could not be started at all. */
  startError?: string;
}

/** Run a shell command line in `cwd`. Success is decided by exit status only (Bun 1.2 sets .error on non-zero exits). */
export function runShell(cmd: string, cwd: string, opts: { timeoutMs?: number; inherit?: boolean } = {}): ShellResult {
  const r = spawnSync("sh", ["-c", cmd], {
    cwd,
    encoding: "utf8",
    timeout: opts.timeoutMs ?? 10 * 60_000,
    stdio: opts.inherit ? "inherit" : "pipe",
    maxBuffer: 64 * 1024 * 1024,
  });
  const status = r.status;
  return {
    ok: status === 0,
    status,
    stdout: (r.stdout as string | null) ?? "",
    stderr: (r.stderr as string | null) ?? "",
    ...(status === null ? { startError: r.error ? String(r.error.message ?? r.error) : `"${cmd}" did not exit (signal ${r.signal ?? "?"}, timeout?)` } : {}),
  };
}

export function reportsDir(root: string, ...sub: string[]): string {
  return resolve(root, "reports", ...sub);
}

/** Print an error the way every command does and return exit code. */
export function fail(cmd: string, e: unknown): number {
  const msg = e instanceof Error ? e.message : String(e);
  console.error(`game ${cmd}: ${msg}`);
  return e instanceof UsageError ? 2 : 1;
}

export type { GameConfig };
