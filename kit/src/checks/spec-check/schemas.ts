import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import type { ErrorObject, ValidateFunction } from "ajv";
import addFormats from "ajv-formats";
import { FORMAT_RE } from "./parse.ts";

/** Custom schema keywords Game Forge uses (annotations only; spec-check reads them). */
export const VOCABULARY = [
  "x-format",
  "x-kind",
  "x-filenames",
  "x-required-headings",
  "x-heading-min-items",
  "x-decisions-rule",
];

export interface FormatSchema {
  format: string;
  name: string;
  version: number;
  id: string;
  file: string;
  markdown: boolean;
  filenames: string[];
  requiredHeadings: string[];
  headingMinItems: Record<string, number>;
  decisionsRule: boolean;
}

function hasSchemas(dir: string): boolean {
  try {
    return statSync(dir).isDirectory() && readdirSync(dir).some((f) => f.endsWith(".schema.json"));
  } catch {
    return false;
  }
}

function walkUpFor(from: string, rel: string): string | null {
  let dir = resolve(from);
  for (;;) {
    const cand = join(dir, rel);
    if (hasSchemas(cand)) return cand;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/**
 * Find forge/schemas: explicit override → walk up from each start dir →
 * schemas shipped in the npm package (kit/pack/forge/schemas) → the hub that holds this kit checkout.
 */
export function locateSchemas(starts: string[], override?: string): string | null {
  if (override) return hasSchemas(resolve(override)) ? resolve(override) : null;
  for (const s of starts) {
    const hit = walkUpFor(s, join("forge", "schemas"));
    if (hit) return hit;
  }
  const here = dirname(fileURLToPath(import.meta.url)); // kit/src/checks/spec-check
  for (const rel of ["../../../pack/forge/schemas", "../../../../forge/schemas"]) {
    const cand = resolve(here, rel);
    if (hasSchemas(cand)) return cand;
  }
  return null;
}

export class SchemaRegistry {
  readonly ajv: Ajv2020;
  /** format name → version → schema */
  readonly byName = new Map<string, Map<number, FormatSchema>>();
  /** basename that must carry a format → format name */
  readonly filenames = new Map<string, FormatSchema>();
  private compiled = new Map<string, ValidateFunction>();

  constructor(readonly dir: string) {
    this.ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false, strictTypes: false, allowUnionTypes: true });
    this.ajv.addVocabulary(VOCABULARY);
    addFormats(this.ajv);
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".schema.json")).sort()) {
      const full = join(dir, file);
      let schema: Record<string, any>;
      try {
        schema = JSON.parse(readFileSync(full, "utf8"));
      } catch (e) {
        throw new Error(`${full}: invalid JSON (${(e as Error).message})`);
      }
      if (typeof schema.$id !== "string") throw new Error(`${full}: missing $id`);
      this.ajv.addSchema(schema);
      const fmt = schema["x-format"];
      if (typeof fmt !== "string") continue;
      const m = FORMAT_RE.exec(fmt);
      if (!m) throw new Error(`${full}: x-format "${fmt}" is not <name>/v<N>`);
      const entry: FormatSchema = {
        format: fmt,
        name: m[1]!,
        version: Number(m[2]),
        id: schema.$id,
        file: full,
        markdown: schema["x-kind"] === "markdown",
        filenames: schema["x-filenames"] ?? [],
        requiredHeadings: schema["x-required-headings"] ?? [],
        headingMinItems: schema["x-heading-min-items"] ?? {},
        decisionsRule: schema["x-decisions-rule"] !== false,
      };
      let versions = this.byName.get(entry.name);
      if (!versions) this.byName.set(entry.name, (versions = new Map()));
      versions.set(entry.version, entry);
    }
    // Known filenames bind to the latest version of their format.
    for (const versions of this.byName.values()) {
      const latest = versions.get(Math.max(...versions.keys()))!;
      for (const f of latest.filenames) this.filenames.set(f, latest);
    }
  }

  latest(name: string): number | undefined {
    const v = this.byName.get(name);
    return v ? Math.max(...v.keys()) : undefined;
  }

  get(format: string): FormatSchema | undefined {
    const m = FORMAT_RE.exec(format);
    if (!m) return undefined;
    return this.byName.get(m[1]!)?.get(Number(m[2]));
  }

  validate(schema: FormatSchema, data: unknown): string[] {
    let fn = this.compiled.get(schema.id);
    if (!fn) {
      fn = this.ajv.getSchema(schema.id);
      if (!fn) throw new Error(`schema ${schema.id} failed to compile`);
      this.compiled.set(schema.id, fn);
    }
    if (fn(data)) return [];
    return formatErrors(fn.errors ?? []);
  }
}

function formatErrors(errors: ErrorObject[]): string[] {
  const out = new Set<string>();
  for (const e of errors) {
    // "must match then schema" and friends only repeat the real error below them.
    if (e.keyword === "if" || e.keyword === "allOf") continue;
    const where = e.instancePath || "/";
    const p = e.params as Record<string, unknown>;
    let msg = e.message ?? e.keyword;
    if (e.keyword === "additionalProperties") msg = `unknown field "${p.additionalProperty}"`;
    else if (e.keyword === "enum") msg = `must be one of: ${(p.allowedValues as unknown[]).join(", ")}`;
    else if (e.keyword === "const") msg = `must be ${JSON.stringify(p.allowedValue)}`;
    out.add(`${where}: ${msg}`);
  }
  return [...out];
}
