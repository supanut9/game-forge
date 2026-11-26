/**
 * spec-check: validate Game Forge design files against forge/schemas.
 *
 * A file's format comes from its `format: <name>/v<N>` key (YAML/JSON top level, or markdown
 * front matter). Files named in a schema's x-filenames (game.config.json, GAME.md) must have one.
 * On top of the JSON Schema it checks markdown headings (x-required-headings, x-heading-min-items),
 * a few cross-field rules per format, locked reference images, and the decisions rule: an approved
 * spec that changed vs git HEAD needs a decisions.md entry naming it.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { addedLines, changedFiles, gitAvailable, headVersion } from "./spec-check/git.ts";
import {
  FORMAT_RE,
  formatOf,
  headingMatches,
  headingsOf,
  kindOf,
  LIST_ITEM_RE,
  parseText,
  sectionLines,
  sniffFormat,
  visibleMarkdown,
} from "./spec-check/parse.ts";
import { CHECK_EXT, gameRoots, inSkippedDir, isHub, realpathLoose, walkFiles } from "./spec-check/paths.ts";
import { locateSchemas, SchemaRegistry, type FormatSchema } from "./spec-check/schemas.ts";
import { mapsUsingTiles, placeholderCheck, semanticChecks } from "./spec-check/semantic.ts";
import type { FileResult, Finding, SpecCheckOptions, SpecCheckReport } from "./spec-check/types.ts";

export type { FileResult, Finding, SpecCheckOptions, SpecCheckReport } from "./spec-check/types.ts";
export { classifyGamePath, gameRoots, findHubFrom, realpathLoose } from "./spec-check/paths.ts";
export { SchemaRegistry, locateSchemas } from "./spec-check/schemas.ts";

/** Generic file names that don't identify a spec on their own in decisions.md. */
const GENERIC_NAMES = new Set(["card.yaml", "anim.yaml", "readback.md", "review.yaml", "post.json", "feedback.json"]);

interface Target {
  abs: string;
  display: string;
  /** Explicitly named by the user (vs discovered by --all / --changed). */
  explicit: boolean;
}

export class SpecCheckError extends Error {}

export async function specCheck(opts: SpecCheckOptions): Promise<SpecCheckReport> {
  const cwd = resolve(opts.cwd);
  const rootGiven = resolve(cwd, opts.root ?? ".");
  const starts = [rootGiven, cwd, ...(opts.paths ?? []).map((p) => dirname(resolve(cwd, p)))];
  const schemasDir = locateSchemas(starts, opts.schemasDir && resolve(cwd, opts.schemasDir));
  if (!schemasDir)
    throw new SpecCheckError(
      opts.schemasDir ? `no *.schema.json in ${opts.schemasDir}` : "forge/schemas not found (walked up from the root and cwd, and looked in the kit package). Pass --schemas <dir>.",
    );
  const reg = new SchemaRegistry(schemasDir);
  const useGit = opts.git !== false && gitAvailable();

  const targets = collectTargets(opts, cwd, rootGiven);
  const files: FileResult[] = [];
  const seen = new Set<string>();
  for (const t of targets) {
    if (seen.has(t.abs)) continue;
    seen.add(t.abs);
    const r = checkFile(reg, t, useGit, cwd);
    if (r) files.push(r);
  }
  const summary = { pass: 0, fail: 0, warn: 0, skip: 0 };
  for (const f of files) summary[f.result]++;
  return { ok: summary.fail === 0, schemasDir, files, summary };
}

function display(cwd: string, p: string): string {
  const rel = relative(cwd, p);
  return rel && !rel.startsWith("..") && !isAbsolute(rel) ? rel : p;
}

function collectTargets(opts: SpecCheckOptions, cwd: string, rootGiven: string): Target[] {
  const out: Target[] = [];
  const realRoot = realpathLoose(rootGiven);
  // Show discovered paths under the root the way the user named it (repos/<g>/… stays repos/<g>/…).
  const shown = (abs: string) => {
    const rel = relative(realRoot, abs);
    return display(cwd, rel.startsWith("..") ? abs : join(rootGiven, rel));
  };
  const addWalk = (dir: string, explicitDir: string | null) => {
    for (const f of walkFiles(dir)) {
      if (/\.txt$/i.test(f)) continue; // tile maps are checked through their map yaml
      const disp = explicitDir ? display(cwd, join(explicitDir, relative(dir, f))) : shown(f);
      out.push({ abs: f, display: disp, explicit: false });
    }
  };

  for (const p of opts.paths ?? []) {
    const given = resolve(cwd, p);
    const abs = realpathLoose(given);
    if (existsSync(abs) && statSync(abs).isDirectory()) addWalk(abs, given);
    else out.push({ abs, display: display(cwd, given), explicit: true });
  }
  if (opts.all) addWalk(realRoot, null);
  if (opts.changed) {
    const roots = [realRoot, ...(isHub(realRoot) ? gameRoots(realRoot) : [])];
    for (const r of roots) {
      for (const f of changedFiles(r)) {
        const rel = relative(r, f);
        if (rel.startsWith("..") || inSkippedDir(rel) || !CHECK_EXT.test(f) || !existsSync(f)) continue;
        if (/\.txt$/i.test(f)) {
          for (const m of mapsUsingTiles(f)) out.push({ abs: realpathLoose(m), display: shown(realpathLoose(m)), explicit: false });
          continue;
        }
        out.push({ abs: f, display: shown(f), explicit: false });
      }
    }
  }
  return out;
}

function result(t: Target, findings: Finding[], format?: string): FileResult {
  const outcome = findings.some((f) => f.level === "error") ? "fail" : findings.length ? "warn" : "pass";
  return { path: t.display, abs: t.abs, format, result: outcome, findings };
}

function skip(t: Target, message: string): FileResult | null {
  return t.explicit ? { path: t.display, abs: t.abs, result: "skip", findings: [{ level: "warning", message }] } : null;
}

export function checkFile(reg: SchemaRegistry, t: Target, useGit: boolean, cwd: string): FileResult | null {
  if (!existsSync(t.abs)) return { path: t.display, abs: t.abs, result: "fail", findings: [{ level: "error", message: "file not found" }] };
  const kind = kindOf(t.abs);
  const name = basename(t.abs);

  // A tile map has no front matter: check the map yaml(s) that point at it instead.
  if (kind === "other") {
    if (/\.txt$/i.test(t.abs)) {
      const maps = mapsUsingTiles(t.abs);
      if (maps.length) {
        const results = maps.map((m) => checkFile(reg, { abs: realpathLoose(m), display: display(cwd, m), explicit: true }, useGit, cwd)!);
        const findings = results.flatMap((r) => r.findings.map((f) => ({ ...f, message: `via ${r.path}: ${f.message}` })));
        return result(t, findings, results[0]?.format);
      }
    }
    return skip(t, "no format (not a .json, .yaml or .md file)");
  }

  const text = readFileSync(t.abs, "utf8");
  const parsed = parseText(t.abs, text);
  const known = reg.filenames.get(name);
  if (parsed.error) {
    const sniffed = sniffFormat(text);
    if (t.explicit || sniffed || known) return result(t, [{ level: "error", message: parsed.error }], sniffed ?? known?.format);
    return null;
  }
  const format = formatOf(parsed);
  if (!format) {
    if (known) return result(t, [{ level: "error", message: `${name} must declare "format: ${known.format}"${kind === "markdown" ? " in its front matter" : ""}` }]);
    return skip(t, "no format key; skipped");
  }

  const findings: Finding[] = [];
  const m = FORMAT_RE.exec(format);
  if (!m) return result(t, [{ level: "error", message: `format "${format}" is not <name>/v<N> (e.g. card/v1)` }], format);
  const [, fname, fver] = m;
  const versions = reg.byName.get(fname!);
  const latest = reg.latest(fname!);
  const schema = reg.get(format);
  if (!versions || !schema) {
    const knownList = versions ? [...versions.keys()].sort((a, b) => a - b).map((v) => `${fname}/v${v}`).join(", ") : "none";
    return result(t, [{ level: "error", message: `unknown format "${format}" (known versions: ${knownList}; schemas in ${display(cwd, reg.dir)})` }], format);
  }
  if (known && known.name !== fname) findings.push({ level: "error", message: `${name} must be format ${known.format}, not ${format}` });
  if (latest !== undefined && Number(fver) < latest)
    findings.push({ level: "warning", message: `on old format ${format}; latest is ${fname}/v${latest} (see forge/templates)` });

  if (schema.markdown && kind !== "markdown") findings.push({ level: "error", message: `${format} is a markdown format; use a .md file with front matter` });
  if (!schema.markdown && kind === "markdown") findings.push({ level: "error", message: `${format} belongs in a .yaml or .json file, not markdown front matter` });

  for (const e of reg.validate(schema, parsed.data)) findings.push({ level: "error", message: e });

  if (kind === "markdown") findings.push(...headingChecks(schema, parsed.body ?? ""));

  const data = parsed.data as Record<string, any>;
  findings.push(...semanticChecks({ abs: t.abs, data, body: parsed.body, name: fname! }));

  if ((data.status === "proposed" || data.status === "approved") && placeholderCheck(data, parsed.body))
    findings.push({ level: "warning", message: `status is ${data.status} but the file still has TODO placeholders` });

  if (useGit) findings.push(...decisionsRule(reg, schema, t.abs, text, data));

  return result(t, findings, format);
}

function headingChecks(schema: FormatSchema, body: string): Finding[] {
  const out: Finding[] = [];
  const vis = visibleMarkdown(body);
  const hs = headingsOf(vis);
  for (const req of schema.requiredHeadings) {
    if (!hs.some((h) => headingMatches(h.text, req))) out.push({ level: "error", message: `missing heading "${req}"` });
  }
  for (const [req, min] of Object.entries(schema.headingMinItems)) {
    const h = hs.find((x) => headingMatches(x.text, req));
    if (!h) continue;
    const n = sectionLines(vis, h).filter((l) => LIST_ITEM_RE.test(l)).length;
    if (n < min) out.push({ level: "error", message: `"${req}" needs at least ${min} list item(s), found ${n}` });
  }
  return out;
}

/** Candidate decisions.md files for a spec: walk up from its folder to the repo root. */
function findDecisions(abs: string, top: string): string | null {
  let dir = dirname(abs);
  for (;;) {
    for (const cand of [join(dir, "decisions.md"), join(dir, "design", "decisions.md")]) if (existsSync(cand)) return cand;
    if (dir === top) return null;
    const up = dirname(dir);
    if (up === dir || relative(top, up).startsWith("..")) return null;
    dir = up;
  }
}

function decisionsRule(reg: SchemaRegistry, schema: FormatSchema, abs: string, text: string, data: Record<string, any>): Finding[] {
  if (!schema.decisionsRule) return [];
  const head = headVersion(abs);
  if (!head || head.text === text) return [];
  const before = parseText(abs, head.text);
  const beforeData = before.data as Record<string, any> | undefined;
  if (!beforeData || beforeData.status !== "approved") return [];
  const beforeFmt = formatOf(before);
  if (beforeFmt && reg.get(beforeFmt)?.decisionsRule === false) return [];

  const decisions = findDecisions(abs, head.top);
  const how = `add a dated entry to design/decisions.md naming ${head.rel}${data.id ? ` or id "${data.id}"` : ""}`;
  if (!decisions) return [{ level: "error", message: `approved spec changed without a decisions.md entry (no decisions.md found): ${how}` }];

  const tokens = new Set<string>([head.rel]);
  const decDir = dirname(decisions);
  const fromDec = relative(decDir, realpathLoose(abs)).split(sep).join("/");
  if (!fromDec.startsWith("..")) tokens.add(fromDec);
  if (!GENERIC_NAMES.has(basename(abs))) tokens.add(basename(abs));
  for (const k of ["id", "level"]) {
    const v = data[k] ?? beforeData[k];
    if (typeof v === "string" && v.length >= 2) tokens.add(v);
  }
  const added = addedLines(head.top, decisions).join("\n");
  const mentioned = [...tokens].some((tok) => added.includes(tok));
  if (!mentioned) return [{ level: "error", message: `approved spec changed without a decisions.md entry: ${how}` }];
  return [];
}

/** Human-readable report lines: `PASS|FAIL|WARN|SKIP <path>: message`. */
export function formatReport(report: SpecCheckReport, opts: { quiet?: boolean } = {}): string {
  const lines: string[] = [];
  for (const f of report.files) {
    if (f.findings.length === 0) {
      if (!opts.quiet) lines.push(`PASS ${f.path}: ${f.format}`);
      continue;
    }
    for (const x of f.findings) {
      const tag = f.result === "skip" ? "SKIP" : x.level === "error" ? "FAIL" : "WARN";
      if (opts.quiet && tag === "SKIP") continue;
      lines.push(`${tag} ${f.path}: ${x.message}`);
    }
  }
  const s = report.summary;
  lines.push(`spec-check: ${s.pass} passed, ${s.fail} failed, ${s.warn} with warnings, ${s.skip} skipped (${report.files.length - s.skip} checked)`);
  return lines.join("\n");
}
