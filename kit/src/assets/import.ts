/**
 * Record and import assets: `forge asset add` (file already under assets/) and
 * `forge asset import` (copy a candidate from .forge-cache/ into assets/ and record it).
 */
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import {
  type Disclosure,
  type ManifestEntry,
  assetsDir,
  loadManifest,
  saveManifest,
  sha256File,
  validateEntry,
} from "./manifest.ts";

export type AssetMeta = Partial<Omit<ManifestEntry, "file" | "sha256">>;

/** Remove undefined fields so a partial update never clears existing values. */
function defined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "")) as Partial<T>;
}

/** Path of `abs` relative to assets/, or null if it isn't inside assets/. */
export function relToAssets(root: string, abs: string): string | null {
  const r = relative(assetsDir(root), abs);
  if (!r || r.startsWith("..") || isAbsolute(r)) return null;
  return r.split("\\").join("/");
}

export interface RecordResult {
  entry: ManifestEntry;
  created: boolean;
  errors: string[];
}

/** Add or update the manifest entry for a file inside assets/. */
export function recordAsset(root: string, absFile: string, meta: AssetMeta): RecordResult {
  const rel = relToAssets(root, absFile);
  if (!rel) return { entry: null as unknown as ManifestEntry, created: false, errors: [`${absFile} is not inside ${assetsDir(root)}`] };
  if (!existsSync(absFile) || !statSync(absFile).isFile()) return { entry: null as unknown as ManifestEntry, created: false, errors: [`${absFile} does not exist`] };
  const m = loadManifest(root);
  const i = m.entries.findIndex((e) => e.file === rel);
  const prev = i >= 0 ? m.entries[i]! : undefined;
  const entry = {
    ...(prev ?? { disclosure: (meta.source === "ai" ? "pre-generated" : "none") as Disclosure }),
    ...defined(meta),
    file: rel,
    sha256: sha256File(absFile),
  } as ManifestEntry;
  const errors = validateEntry(entry, rel);
  if (errors.length) return { entry, created: !prev, errors };
  if (i >= 0) m.entries[i] = entry;
  else m.entries.push(entry);
  saveManifest(root, m);
  return { entry, created: !prev, errors: [] };
}

export interface ImportResult extends RecordResult {
  from: string;
  to: string;
}

/**
 * Copy a candidate into assets/<to> and record it. The candidate may be a path (relative to cwd)
 * or a path relative to <root>/.forge-cache/. `to` is relative to assets/ (a leading "assets/" is
 * accepted); a trailing "/" or an existing directory keeps the candidate's file name.
 */
export function importCandidate(root: string, cwd: string, candidate: string, to: string, meta: AssetMeta): ImportResult {
  const tries = [resolve(cwd, candidate), join(root, ".forge-cache", candidate), resolve(root, candidate)];
  const from = tries.find((p) => existsSync(p) && statSync(p).isFile());
  if (!from) return { entry: null as unknown as ManifestEntry, created: false, errors: [`candidate not found: ${candidate} (looked in . and .forge-cache/)`], from: candidate, to };
  let t = to.replace(/^\.?\/?assets\//, "");
  let dest = join(assetsDir(root), t);
  if (t.endsWith("/") || (existsSync(dest) && statSync(dest).isDirectory())) dest = join(dest, basename(from));
  if (!relToAssets(root, dest)) return { entry: null as unknown as ManifestEntry, created: false, errors: [`--to must stay inside assets/`], from, to: dest };
  // validate the metadata before touching the file system
  const probe = validateEntry({ disclosure: meta.source === "ai" ? "pre-generated" : "none", ...defined(meta), file: "x", sha256: "0".repeat(64) }, "import");
  if (probe.length) return { entry: null as unknown as ManifestEntry, created: false, errors: probe, from, to: dest };
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(from, dest);
  const r = recordAsset(root, dest, meta);
  return { ...r, from, to: dest };
}

