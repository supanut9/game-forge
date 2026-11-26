// scenario/v1 runner: scripted input + assertions against a headless game, with precise failure messages.
import { parse as parseYaml } from "yaml";
import type { InputFrame, Selector } from "../core/types.ts";
import type { AssertOp } from "../core/trace.ts";
import { stableStringify } from "../core/trace.ts";
import { resolvePath } from "../core/path.ts";
import type { HeadlessGame } from "../adapters/ts-core/index.ts";

export type ScenarioStep =
  | { input: InputFrame }
  | { step: number }
  | { assert: Record<string, AssertOp> }
  | { expect_event: { type: string; count?: number | AssertOp; where?: Record<string, AssertOp> } }
  | { call: Record<string, unknown> }
  | { assert_query: { selector?: Selector; count?: number | AssertOp; each?: Record<string, AssertOp> } }
  | { snapshot: string }
  | { restore: string };

export interface ScenarioV1 {
  format: "scenario/v1";
  name: string;
  seed?: number;
  level?: string;
  needs?: string[];
  steps: ScenarioStep[];
}

export const STEP_KINDS = ["input", "step", "assert", "expect_event", "call", "assert_query", "snapshot", "restore"] as const;
export const ASSERT_OPS = ["eq", "ne", "gt", "gte", "lt", "lte", "approx", "exists"] as const;

export interface StepOutcome {
  /** 1-based step number as written in the file. */
  index: number;
  kind: string;
  ok: boolean;
  frame: number;
  message?: string;
}

export interface ScenarioResult {
  name: string;
  file?: string;
  passed: boolean;
  seed: number;
  level?: string;
  frame: number;
  steps: StepOutcome[];
  failures: string[];
  durationMs: number;
}

export class ScenarioFormatError extends Error {
  constructor(
    public readonly file: string,
    public readonly problems: string[],
  ) {
    super(`${file}: invalid scenario/v1:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
    this.name = "ScenarioFormatError";
  }
}

// ---------- assertion helpers (shared with replay expectations) ----------

export function fmt(v: unknown): string {
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(4)));
  if (typeof v === "string") return v;
  if (v === undefined) return "undefined";
  const s = stableStringify(v);
  return s.length > 120 ? `${s.slice(0, 117)}...` : s;
}

const deepEq = (a: unknown, b: unknown) => a === b || stableStringify(a) === stableStringify(b);

/**
 * Check one value against an op spec. Returns null when it passes, else "<op> <expected> but was <actual>".
 * A non-object spec (number/string/bool/null) means eq.
 */
export function checkOp(found: boolean, actual: unknown, spec: AssertOp | undefined): string | null {
  if (spec === null || typeof spec !== "object" || Array.isArray(spec)) {
    if (!found) return `eq ${fmt(spec)} but it is missing`;
    return deepEq(actual, spec) ? null : `eq ${fmt(spec)} but was ${fmt(actual)}`;
  }
  const keys = Object.keys(spec);
  if (keys.length === 0) return `has an empty check {}; use one of ${ASSERT_OPS.join(", ")}`;
  for (const op of keys) {
    const want = (spec as Record<string, unknown>)[op];
    if (op === "exists") {
      if (!!want !== found) return want ? "exists but it is missing" : `exists false but was ${fmt(actual)}`;
      continue;
    }
    if (!(ASSERT_OPS as readonly string[]).includes(op)) return `uses unknown op "${op}"; valid ops: ${ASSERT_OPS.join(", ")}`;
    if (!found) return `${op} ${fmt(want)} but it is missing`;
    switch (op) {
      case "eq":
        if (!deepEq(actual, want)) return `eq ${fmt(want)} but was ${fmt(actual)}`;
        break;
      case "ne":
        if (deepEq(actual, want)) return `ne ${fmt(want)} but was ${fmt(actual)}`;
        break;
      case "gt":
      case "gte":
      case "lt":
      case "lte": {
        if (typeof want !== "number") return `${op} needs a number (got ${fmt(want)})`;
        if (typeof actual !== "number") return `${op} ${fmt(want)} but was ${fmt(actual)} (not a number)`;
        const ok = op === "gt" ? actual > want : op === "gte" ? actual >= want : op === "lt" ? actual < want : actual <= want;
        if (!ok) return `${op} ${fmt(want)} but was ${fmt(actual)}`;
        break;
      }
      case "approx": {
        const a = want as { value?: unknown; tol?: unknown };
        if (!a || typeof a.value !== "number") return "approx needs { value: <number>, tol: <number> }";
        const tol = typeof a.tol === "number" ? a.tol : 1e-6;
        if (typeof actual !== "number" || Math.abs(actual - a.value) > tol) return `approx ${fmt(a.value)}±${fmt(tol)} but was ${fmt(actual)}`;
        break;
      }
    }
  }
  return null;
}

/** Check every `path: spec` pair against obj; returns "path <op> <want> but was <actual>" for each failure. */
export function checkAssertions(obj: unknown, spec: Record<string, AssertOp>): string[] {
  const out: string[] = [];
  for (const [path, s] of Object.entries(spec)) {
    let hit;
    try {
      hit = resolvePath(obj, path);
    } catch (e) {
      out.push((e as Error).message);
      continue;
    }
    const msg = checkOp(hit.found, hit.value, s);
    if (msg) out.push(`${path} ${msg}${!hit.found && hit.missingAt && hit.missingAt !== path ? ` (no "${hit.missingAt}")` : ""}`);
  }
  return out;
}

const countSpec = (c: number | AssertOp | undefined): AssertOp => (c === undefined ? { gte: 1 } : typeof c === "number" ? { eq: c } : c);

function describeSpec(spec: AssertOp): string {
  if (spec === null || typeof spec !== "object") return `eq ${fmt(spec)}`;
  return Object.entries(spec)
    .map(([k, v]) => `${k} ${fmt(v)}`)
    .join(" ");
}

// ---------- parsing ----------

export function validateScenario(raw: unknown): string[] {
  const p: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return ["file must be a YAML mapping with format, name and steps"];
  const o = raw as Record<string, any>;
  if (o.format !== "scenario/v1") p.push(`format must be "scenario/v1" (got ${JSON.stringify(o.format)})`);
  if (typeof o.name !== "string" || !o.name) p.push("name is required (a short sentence of what the scenario proves)");
  if (o.seed !== undefined && typeof o.seed !== "number") p.push("seed must be a number");
  if (o.level !== undefined && typeof o.level !== "string") p.push("level must be a string");
  if (o.needs !== undefined && (!Array.isArray(o.needs) || o.needs.some((n: unknown) => typeof n !== "string"))) p.push("needs must be a list of capability names");
  if (!Array.isArray(o.steps) || o.steps.length === 0) {
    p.push("steps must be a non-empty list");
    return p;
  }
  o.steps.forEach((s: unknown, i: number) => {
    const n = i + 1;
    if (!s || typeof s !== "object" || Array.isArray(s)) return p.push(`step ${n} must be a mapping like { step: 30 }`);
    const keys = Object.keys(s);
    if (keys.length !== 1) return p.push(`step ${n} must have exactly one key (one of ${STEP_KINDS.join(", ")}); got ${keys.join(", ") || "none"}`);
    const k = keys[0]!;
    const v = (s as Record<string, any>)[k];
    if (!(STEP_KINDS as readonly string[]).includes(k)) return p.push(`step ${n} has unknown key "${k}" (expected one of ${STEP_KINDS.join(", ")})`);
    if (k === "step" && (!Number.isInteger(v) || v < 0)) p.push(`step ${n}: step must be a frame count >= 0 (got ${JSON.stringify(v)})`);
    if (k === "input" && (typeof v !== "object" || v === null || Array.isArray(v))) p.push(`step ${n}: input must be a mapping like { right: true }`);
    if ((k === "assert" || k === "call") && (typeof v !== "object" || v === null || Array.isArray(v) || !Object.keys(v).length))
      p.push(`step ${n}: ${k} must be a non-empty mapping`);
    if (k === "expect_event" && (typeof v !== "object" || v === null || typeof v.type !== "string")) p.push(`step ${n}: expect_event needs { type: <event type>, count?: ... }`);
    if (k === "assert_query" && (typeof v !== "object" || v === null)) p.push(`step ${n}: assert_query needs { selector: {...}, count?: ..., each?: {...} }`);
    if ((k === "snapshot" || k === "restore") && typeof v !== "string") p.push(`step ${n}: ${k} needs a name string`);
  });
  return p;
}

export function parseScenario(text: string, file = "<scenario>"): ScenarioV1 {
  let raw: unknown;
  try {
    raw = parseYaml(text);
  } catch (e) {
    throw new ScenarioFormatError(file, [`not valid YAML: ${(e as Error).message}`]);
  }
  const problems = validateScenario(raw);
  if (problems.length) throw new ScenarioFormatError(file, problems);
  return raw as ScenarioV1;
}

export async function loadScenarioFile(file: string): Promise<ScenarioV1> {
  const { readFileSync } = await import("node:fs");
  return parseScenario(readFileSync(file, "utf8"), file);
}

/** List scenario files (scenarios/*.yaml|yml, sorted) under a game root. */
export async function listScenarioFiles(root: string): Promise<string[]> {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const dir = path.join(root, "scenarios");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /\.ya?ml$/i.test(f))
    .sort()
    .map((f) => path.join(dir, f));
}

// ---------- runner ----------

export function runScenario(scn: ScenarioV1, game: HeadlessGame, file?: string): ScenarioResult {
  const t0 = performance.now();
  const seed = scn.seed ?? 1;
  const steps: StepOutcome[] = [];
  const failures: string[] = [];
  const done = (): ScenarioResult => ({
    name: scn.name,
    ...(file ? { file } : {}),
    passed: failures.length === 0,
    seed,
    ...(scn.level ? { level: scn.level } : {}),
    frame: game.frame,
    steps,
    failures,
    durationMs: Math.round((performance.now() - t0) * 100) / 100,
  });

  try {
    game.reset({ seed, level: scn.level });
  } catch (e) {
    failures.push(`reset (seed ${seed}${scn.level ? `, level ${scn.level}` : ""}) failed: ${(e as Error).message}`);
    return done();
  }
  if (scn.needs?.length) {
    const caps = game.hello().capabilities;
    const missing = scn.needs.filter((n) => !caps.includes(n));
    if (missing.length) {
      failures.push(`needs [${missing.join(", ")}] but the game's capabilities are: ${caps.join(", ")}`);
      return done();
    }
  }

  const snapIds = new Map<string, string>();
  for (let i = 0; i < scn.steps.length; i++) {
    const n = i + 1;
    const s = scn.steps[i] as Record<string, any>;
    const kind = Object.keys(s)[0]!;
    const v = s[kind];
    const errs: string[] = [];
    try {
      switch (kind) {
        case "input":
          game.step(0, v as InputFrame);
          break;
        case "step":
          game.step(v as number);
          break;
        case "assert":
          for (const m of checkAssertions(game.state, v)) errs.push(`step ${n} assert ${m}`);
          break;
        case "expect_event": {
          let evs = game.events().filter((e) => e.type === v.type);
          if (v.where) evs = evs.filter((e) => checkAssertions(e, v.where).length === 0);
          const spec = countSpec(v.count);
          const m = checkOp(true, evs.length, spec);
          if (m) {
            const seen = new Map<string, number>();
            for (const e of game.events()) seen.set(e.type, (seen.get(e.type) ?? 0) + 1);
            const list = [...seen].map(([t, c]) => `${t}×${c}`).join(", ") || "none";
            errs.push(`step ${n} expect_event ${v.type}${v.where ? " (where …)" : ""} count ${m} (events so far: ${list})`);
          }
          break;
        }
        case "call":
          for (const [cmd, args] of Object.entries(v as Record<string, unknown>)) {
            try {
              game.call(cmd, args ?? undefined);
            } catch (e) {
              errs.push(`step ${n} call ${cmd} failed: ${(e as Error).message}`);
            }
          }
          break;
        case "assert_query": {
          const sel = (v.selector ?? {}) as Selector;
          const ents = game.query(sel);
          if (v.count !== undefined || !v.each) {
            const m = checkOp(true, ents.length, countSpec(v.count));
            if (m) errs.push(`step ${n} assert_query ${fmt(sel)} count ${m}`);
          }
          if (v.each)
            for (const e of ents)
              for (const m of checkAssertions(e, v.each)) errs.push(`step ${n} assert_query ${fmt(sel)} entity ${e.id}: ${m}`);
          break;
        }
        case "snapshot":
          snapIds.set(v, game.snapshot());
          break;
        case "restore": {
          const id = snapIds.get(v);
          if (!id) errs.push(`step ${n} restore "${v}" but no snapshot with that name was taken earlier (have: ${[...snapIds.keys()].join(", ") || "none"})`);
          else game.restore(id);
          break;
        }
      }
    } catch (e) {
      errs.push(`step ${n} ${kind} threw: ${(e as Error).message}`);
    }
    steps.push({ index: n, kind, ok: errs.length === 0, frame: game.frame, ...(errs.length ? { message: errs.join("; ") } : {}) });
    if (errs.length) {
      failures.push(...errs);
      break; // later steps depend on this one; stop at the first failure
    }
  }
  return done();
}

export { describeSpec };
