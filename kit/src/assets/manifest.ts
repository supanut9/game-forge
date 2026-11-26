/**
 * assets/manifest.json (manifest/v1): one provenance entry per game-ready file.
 * Feeds the licence check, the store AI disclosure and regenerating a file later.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative } from "node:path";

export const SOURCES = ["ai", "hand", "library"] as const;
export const DISCLOSURES = ["pre-generated", "live", "none"] as const;
export type AssetSource = (typeof SOURCES)[number];
export type Disclosure = (typeof DISCLOSURES)[number];

export interface ManifestEntry {
  /** path relative to assets/, e.g. processed/ember-knight/idle.png */
  file: string;
  spec?: string;
  source: AssetSource;
  tool?: string;
  model?: string;
  plan?: string;
  prompt?: string;
  seed?: number | string;
  refs?: string[];
  licence?: string;
  /** "desk:<review id>" or who approved it; empty = not approved */
  approved?: string;
  disclosure: Disclosure;
  sha256: string;
}

export interface Manifest {
  format: "manifest/v1";
  entries: ManifestEntry[];
}

export function assetsDir(root: string): string {
  return join(root, "assets");
}
export function manifestPath(root: string): string {
  return join(assetsDir(root), "manifest.json");
}

export function emptyManifest(): Manifest {
  return { format: "manifest/v1", entries: [] };
}

export function loadManifest(root: string): Manifest {
  const p = manifestPath(root);
  if (!existsSync(p)) return emptyManifest();
  const raw = JSON.parse(readFileSync(p, "utf8"));
  // tolerate a bare array of entries
  if (Array.isArray(raw)) return { format: "manifest/v1", entries: raw };
  if (!raw || typeof raw !== "object") throw new Error(`${p} is not a manifest object`);
  return { format: "manifest/v1", entries: Array.isArray(raw.entries) ? raw.entries : [] };
}

export function saveManifest(root: string, m: Manifest): void {
  const p = manifestPath(root);
  mkdirSync(dirname(p), { recursive: true });
  const entries = [...m.entries].sort((a, b) => a.file.localeCompare(b.file));
  writeFileSync(p, JSON.stringify({ format: "manifest/v1", entries }, null, 2) + "\n");
}

export function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/** Field-level validation of one entry (no file system access). */
export function validateEntry(e: unknown, at = "entry"): string[] {
  const errs: string[] = [];
  if (!e || typeof e !== "object") return [`${at} must be an object`];
  const x = e as Record<string, unknown>;
  if (typeof x.file !== "string" || !x.file) errs.push(`${at}.file is required`);
  else if (x.file.startsWith("/") || x.file.split("/").includes("..")) errs.push(`${at}.file must be relative to assets/ without ".."`);
  if (!SOURCES.includes(x.source as AssetSource)) errs.push(`${at}.source must be ${SOURCES.join("|")}`);
  if (!DISCLOSURES.includes(x.disclosure as Disclosure)) errs.push(`${at}.disclosure must be ${DISCLOSURES.join("|")}`);
  if (typeof x.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(x.sha256)) errs.push(`${at}.sha256 must be 64 hex chars`);
  if (x.refs !== undefined && (!Array.isArray(x.refs) || !x.refs.every((r) => typeof r === "string"))) errs.push(`${at}.refs must be a list of strings`);
  for (const k of ["spec", "tool", "model", "plan", "prompt", "licence", "approved"]) if (x[k] !== undefined && typeof x[k] !== "string") errs.push(`${at}.${k} must be a string`);
  if (x.seed !== undefined && typeof x.seed !== "number" && typeof x.seed !== "string") errs.push(`${at}.seed must be a number or string`);
  if (x.source === "ai") {
    if (!x.tool) errs.push(`${at}: AI asset needs tool`);
    if (x.disclosure === "none") errs.push(`${at}: AI asset players see must be disclosed (pre-generated or live)`);
  }
  return errs;
}

function walk(dir: string, out: string[]): void {
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) {
    if (f.startsWith(".")) continue;
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
}

export interface ManifestCheck {
  ok: boolean;
  errors: string[];
  files: number;
  entries: number;
}

/**
 * Every file under assets/processed has an entry with licence + approved; every sha256 matches;
 * every entry points to an existing file; fields are valid; no duplicate entries.
 */
export function checkManifest(root: string): ManifestCheck {
  const errors: string[] = [];
  let m: Manifest;
  try {
    m = loadManifest(root);
  } catch (e) {
    return { ok: false, errors: [(e as Error).message], files: 0, entries: 0 };
  }
  const base = assetsDir(root);
  const byFile = new Map<string, ManifestEntry>();
  m.entries.forEach((e, i) => {
    const at = `entries[${i}]${e && typeof e.file === "string" ? ` (${e.file})` : ""}`;
    errors.push(...validateEntry(e, at));
    if (!e || typeof e.file !== "string") return;
    if (byFile.has(e.file)) errors.push(`${at}: duplicate entry for ${e.file}`);
    byFile.set(e.file, e);
    const p = join(base, e.file);
    if (!existsSync(p)) errors.push(`${e.file}: entry points to a missing file`);
    else if (typeof e.sha256 === "string" && /^[0-9a-f]{64}$/.test(e.sha256) && sha256File(p) !== e.sha256) errors.push(`${e.file}: sha256 does not match the file (changed after it was recorded?)`);
  });
  const files: string[] = [];
  walk(join(base, "processed"), files);
  for (const f of files) {
    const rel = relative(base, f).split("\\").join("/");
    const e = byFile.get(rel);
    if (!e) {
      errors.push(`${rel}: no manifest entry (forge asset add ${join("assets", rel)} --source … --licence … --approved …)`);
      continue;
    }
    if (!e.licence || !String(e.licence).trim()) errors.push(`${rel}: missing licence`);
    if (!e.approved || !String(e.approved).trim()) errors.push(`${rel}: not approved`);
  }
  return { ok: errors.length === 0, errors, files: files.length, entries: m.entries.length };
}

export type ContentType = "art" | "audio" | "3d" | "text" | "video" | "other";

const EXT: Record<string, ContentType> = {
  ".png": "art", ".jpg": "art", ".jpeg": "art", ".webp": "art", ".gif": "art", ".svg": "art", ".aseprite": "art", ".psd": "art", ".ktx2": "art",
  ".wav": "audio", ".ogg": "audio", ".mp3": "audio", ".flac": "audio", ".m4a": "audio", ".opus": "audio",
  ".glb": "3d", ".gltf": "3d", ".fbx": "3d", ".obj": "3d", ".blend": "3d",
  ".txt": "text", ".md": "text", ".json": "text", ".yaml": "text", ".yml": "text", ".csv": "text", ".po": "text",
  ".mp4": "video", ".webm": "video", ".mov": "video",
};

export function contentType(file: string): ContentType {
  return EXT[extname(file).toLowerCase()] ?? "other";
}
