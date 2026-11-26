import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { FORMAT_RE, formatOf, headingMatches, headingsOf, parseText, sectionLines, visibleMarkdown } from "./parse.ts";
import type { Finding } from "./types.ts";

export interface SemanticCtx {
  abs: string;
  data: Record<string, any>;
  body?: string;
  name: string;
}

type Check = (c: SemanticCtx, out: Finding[]) => void;

const err = (out: Finding[], message: string) => out.push({ level: "error", message });
const warn = (out: Finding[], message: string) => out.push({ level: "warning", message });

function stripFragment(p: string): string {
  const i = p.indexOf("#");
  return i >= 0 ? p.slice(0, i) : p;
}

export function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/** Shared lock rule for a locked reference image (card.visual.ref, readback.ref). */
function refLock(c: SemanticCtx, field: string, ref: unknown, sha: unknown, out: Finding[]) {
  if (typeof ref !== "string" || ref.trim() === "") return;
  const target = resolve(dirname(c.abs), stripFragment(ref));
  if (!existsSync(target)) {
    const msg = `${field} "${ref}" not found (looked at ${relative(process.cwd(), target) || target})`;
    if (c.data.status === "approved" || typeof sha === "string") err(out, msg);
    else warn(out, msg);
    return;
  }
  if (typeof sha === "string") {
    const actual = sha256File(target);
    if (actual !== sha.toLowerCase())
      err(out, `${field} "${ref}" changed since it was locked (sha256 ${actual.slice(0, 12)}… ≠ ${sha.slice(0, 12)}…). The approved reference is locked: restore it, or get the human's approval, log it in decisions.md and update the sha256`);
  } else if (c.data.status === "approved") {
    warn(out, `${field} is not locked: add ${field}_sha256 (shasum -a 256 ${ref})`);
  }
}

/** Find the 01-loop.md (loop/v*) that governs a card: walk up a few folders, stopping at the game root. */
function findLoop(from: string): string | null {
  let dir = dirname(from);
  for (let i = 0; i < 6; i++) {
    for (const cand of [join(dir, "01-loop.md"), join(dir, "design", "01-loop.md")]) if (existsSync(cand)) return cand;
    if (existsSync(join(dir, "game.config.json")) || existsSync(join(dir, ".git"))) return null;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
  return null;
}

const card: Check = (c, out) => {
  const loopPath = findLoop(c.abs);
  if (loopPath && Array.isArray(c.data.pillars)) {
    const p = parseText(loopPath, readFileSync(loopPath, "utf8"));
    const fmt = formatOf(p);
    const pillars = (p.data as any)?.pillars;
    if (fmt && FORMAT_RE.exec(fmt)?.[1] === "loop" && Array.isArray(pillars)) {
      const known = pillars.map((x: any) => x?.id).filter((x: unknown) => typeof x === "string");
      for (const id of c.data.pillars)
        if (!known.includes(id)) err(out, `pillar "${id}" is not declared in ${relative(dirname(c.abs), loopPath)} (known: ${known.join(", ") || "none"})`);
    }
  }
  const v = c.data.visual;
  if (v && typeof v === "object") refLock(c, "visual.ref", v.ref, v.ref_sha256, out);
};

const readback: Check = (c, out) => refLock(c, "ref", c.data.ref, c.data.ref_sha256, out);

const anim: Check = (c, out) => {
  const seen = new Set<string>();
  for (const a of c.data.animations ?? []) {
    if (!a || typeof a !== "object") continue;
    if (seen.has(a.name)) err(out, `animation "${a.name}" is listed twice`);
    seen.add(a.name);
    const n = a.frames;
    if (typeof n !== "number") continue;
    for (const k of a.key_poses ?? [])
      if (typeof k?.frame === "number" && k.frame >= n) err(out, `${a.name}: key pose at frame ${k.frame} but the animation has ${n} frames (0-${n - 1})`);
    if (typeof a.hit_frame === "number" && a.hit_frame >= n) err(out, `${a.name}: hit_frame ${a.hit_frame} is outside 0-${n - 1}`);
  }
};

const map: Check = (c, out) => {
  const tiles = c.data.tiles;
  if (typeof tiles !== "string") return;
  const file = resolve(dirname(c.abs), tiles);
  if (!existsSync(file)) return err(out, `tiles file "${tiles}" not found`);
  const legend = c.data.legend && typeof c.data.legend === "object" ? c.data.legend : {};
  const rows = readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "" && !/^#(\s|$)/.test(l));
  if (rows.length === 0) return err(out, `tiles file "${tiles}" has no tile rows`);
  const unknown = new Set<string>();
  for (const r of rows) for (const ch of r) if (!(ch in legend)) unknown.add(ch);
  if (unknown.size) err(out, `${tiles} uses characters missing from legend: ${[...unknown].map((x) => JSON.stringify(x)).join(" ")}`);
  const widths = new Set(rows.map((r) => r.length));
  if (widths.size > 1) warn(out, `${tiles} rows have different widths (${[...widths].join(", ")}); pad with air`);
  const meanings = Object.values(legend).map((x) => String(x).toLowerCase());
  for (const need of ["start", "goal"]) if (!meanings.includes(need)) warn(out, `legend has no "${need}" tile; the reachability check needs one`);
  const width = Math.max(...widths);
  for (const b of c.data.beats ?? []) {
    const at = Array.isArray(b?.at) ? b.at : typeof b?.at === "number" ? [b.at, b.at] : null;
    if (at && (at[0] >= width || at[1] >= width || at[0] > at[1])) warn(out, `beat "${b.what}" at [${at.join(", ")}] is outside the map (width ${width})`);
  }
};

const dialogue: Check = (c, out) => {
  const nodes: any[] = Array.isArray(c.data.nodes) ? c.data.nodes : [];
  const ids = new Map<string, any>();
  for (const n of nodes) {
    if (ids.has(n?.id)) err(out, `node "${n.id}" is defined twice`);
    ids.set(n?.id, n);
  }
  const speakers = new Set(c.data.speakers ?? []);
  const max = c.data.max_chars;
  const edges = (n: any): string[] => [...(n.next ? [n.next] : []), ...(n.choices ?? []).map((x: any) => x?.next)].filter(Boolean);
  for (const n of nodes) {
    if (!n || typeof n !== "object") continue;
    if (n.speaker && !speakers.has(n.speaker)) err(out, `node "${n.id}": speaker "${n.speaker}" is not in speakers`);
    for (const t of edges(n)) if (!ids.has(t)) err(out, `node "${n.id}" points at missing node "${t}"`);
    if (!n.end && edges(n).length === 0) err(out, `node "${n.id}" is a dead end: give it next, choices or end: true`);
    if (typeof max === "number") {
      for (const text of [n.text, ...(n.choices ?? []).map((x: any) => x?.text)])
        if (typeof text === "string" && text.length > max) err(out, `node "${n.id}": line is ${text.length} chars, max_chars is ${max}`);
    }
  }
  if (!ids.has(c.data.start)) return err(out, `start node "${c.data.start}" does not exist`);
  const seen = new Set<string>([c.data.start]);
  const queue = [c.data.start];
  while (queue.length) for (const t of edges(ids.get(queue.shift()) ?? {})) if (ids.has(t) && !seen.has(t)) (seen.add(t), queue.push(t));
  for (const id of ids.keys()) if (!seen.has(id)) err(out, `node "${id}" can't be reached from start`);
};

const uiScreen: Check = (c, out) => {
  const els: any[] = Array.isArray(c.data.elements) ? c.data.elements : [];
  const ids = new Set<string>();
  for (const e of els) {
    if (ids.has(e?.id)) err(out, `element "${e.id}" is defined twice`);
    ids.add(e?.id);
    for (const s of e?.states ?? []) if (!(s in (c.data.states ?? {}))) err(out, `element "${e.id}": unknown state "${s}"`);
  }
  for (const l of c.data.links ?? []) if (l?.from && !ids.has(l.from)) err(out, `link from "${l.from}" is not an element of this screen`);
};

const generation: Check = (c, out) => {
  const { show_human, candidates_per_ask } = c.data;
  if (typeof show_human === "number" && typeof candidates_per_ask === "number" && show_human > candidates_per_ask)
    err(out, `show_human (${show_human}) can't exceed candidates_per_ask (${candidates_per_ask})`);
};

const music: Check = (c, out) => {
  const lp = c.data.loop_points;
  if (lp && typeof lp.start_s === "number" && typeof lp.end_s === "number") {
    if (lp.end_s <= lp.start_s) err(out, `loop_points.end_s must be after start_s`);
    if (typeof c.data.length_s === "number" && lp.end_s > c.data.length_s) err(out, `loop_points.end_s (${lp.end_s}) is past length_s (${c.data.length_s})`);
  }
};

const sfx: Check = (c, out) => {
  const l = c.data.length_ms;
  if (l && typeof l.min === "number" && typeof l.max === "number" && l.max < l.min) err(out, `length_ms.max must be ≥ length_ms.min`);
};

const openQuestions: Check = (c, out) => {
  if (typeof c.data.open !== "number" || c.body === undefined) return;
  const vis = visibleMarkdown(c.body);
  const h = headingsOf(vis).find((x) => headingMatches(x.text, "## Open"));
  if (!h) return;
  const count = sectionLines(vis, h).filter((l) => /^\s*[-*]\s+\[ \]/.test(l)).length;
  if (count !== c.data.open) err(out, `front matter says open: ${c.data.open} but "## Open" lists ${count} unchecked item(s)`);
};

const CHECKS: Record<string, Check> = {
  card,
  readback,
  anim,
  map,
  dialogue,
  "ui-screen": uiScreen,
  generation,
  music,
  sfx,
  "open-questions": openQuestions,
};

export function semanticChecks(c: SemanticCtx): Finding[] {
  const out: Finding[] = [];
  CHECKS[c.name]?.(c, out);
  return out;
}

/** Placeholder text left in a spec that is proposed or approved. */
export function placeholderCheck(data: unknown, body: string | undefined): boolean {
  const re = /\bTODO\b/;
  const walk = (v: unknown): boolean => {
    if (typeof v === "string") return re.test(v);
    if (Array.isArray(v)) return v.some(walk);
    if (v && typeof v === "object") return Object.values(v).some(walk);
    return false;
  };
  return walk(data) || (body !== undefined && re.test(visibleMarkdown(body)));
}

/** Map .yaml files next to a .txt that use it as their tiles file. */
export function mapsUsingTiles(txt: string): string[] {
  const dir = dirname(txt);
  let names: string[] = [];
  try {
    names = readdirSync(dir).filter((n) => /\.ya?ml$/i.test(n));
  } catch {
    return [];
  }
  return names
    .map((n) => join(dir, n))
    .filter((f) => {
      const p = parseText(f, readFileSync(f, "utf8"));
      const fmt = formatOf(p);
      const tiles = (p.data as any)?.tiles;
      return !!fmt && fmt.startsWith("map/") && typeof tiles === "string" && resolve(dir, tiles) === resolve(txt);
    });
}

