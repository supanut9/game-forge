/**
 * `forge review prepare <assetDir>`: review/review.yaml (review/v1) + review/**\/checks.json +
 * readback.md → review/post.json, the desk document with local file paths. The agent uploads each
 * file to the desk artifact's asset store, swaps `file` for the returned asset `id`, and writes the
 * doc to collection "reviews" as `<asset>-v<version>`.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import YAML from "yaml";
import { type Check, CHECK_STATUSES, type ReviewImage, type ReviewPost, REVIEW_KINDS } from "./types.ts";

export interface Upload {
  /** key path inside the post, e.g. images[0].file or images[2].options[1].file */
  at: string;
  /** path relative to the asset dir (as written in post.json) */
  file: string;
  /** absolute path on disk */
  path: string;
  contentType: string;
}

export interface PreparedPost {
  docId: string;
  post: ReviewPost & { status: "waiting"; postedAt: string; feedback: null };
  uploads: Upload[];
  postFile: string;
  errors: string[];
}

const TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".flac": "audio/flac",
};

/** Strip YAML front matter (--- … ---) and a leading `format: x/v1` line. */
export function markdownBody(text: string): string {
  let t = text.replace(/^﻿/, "");
  const fm = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(t);
  if (fm) t = t.slice(fm[0].length);
  t = t.replace(/^format:\s*\S+\s*\r?\n/, "");
  return t.trim();
}

function walkChecks(dir: string, out: string[], depth = 0): void {
  if (!existsSync(dir) || depth > 3) return;
  for (const f of readdirSync(dir).sort()) {
    const p = join(dir, f);
    const st = statSync(p);
    if (st.isDirectory()) walkChecks(p, out, depth + 1);
    else if (f === "checks.json" || f.endsWith(".checks.json")) out.push(p);
  }
}

function isCheck(c: unknown): c is Check {
  if (!c || typeof c !== "object") return false;
  const x = c as Record<string, unknown>;
  return typeof x.name === "string" && typeof x.detail === "string" && CHECK_STATUSES.includes(x.status as Check["status"]);
}

export function prepareReview(assetDirIn: string, now = new Date()): PreparedPost {
  const assetDir = resolve(assetDirIn);
  const reviewDir = join(assetDir, "review");
  const yamlFile = join(reviewDir, "review.yaml");
  const errors: string[] = [];
  if (!existsSync(yamlFile)) throw new Error(`missing ${relative(process.cwd(), yamlFile) || yamlFile} (start from forge/templates/review.yaml)`);
  const raw = (YAML.parse(readFileSync(yamlFile, "utf8")) ?? {}) as Record<string, any>;

  if (raw.format !== "review/v1") errors.push(`format must be "review/v1" (got ${JSON.stringify(raw.format)})`);
  for (const k of ["asset", "title"]) if (typeof raw[k] !== "string" || !raw[k].trim()) errors.push(`${k} is required`);
  if (!REVIEW_KINDS.includes(raw.kind)) errors.push(`kind must be one of ${REVIEW_KINDS.join("|")}`);
  if (!Number.isInteger(raw.version) || raw.version < 1) errors.push("version must be an integer ≥ 1");
  if (raw.asset && !/^[a-z0-9][a-z0-9_-]*$/i.test(String(raw.asset))) errors.push("asset must be a slug (letters, digits, - and _)");

  const uploads: Upload[] = [];
  const resolveFile = (f: unknown, at: string): string | undefined => {
    if (typeof f !== "string" || !f.trim()) {
      errors.push(`${at} is required`);
      return undefined;
    }
    const candidates = [join(reviewDir, f), join(assetDir, f)];
    const hit = candidates.find((p) => existsSync(p) && statSync(p).isFile());
    if (!hit) {
      errors.push(`${at}: file not found: ${f} (looked in review/ and the asset dir)`);
      return undefined;
    }
    const relp = relative(assetDir, hit);
    uploads.push({ at, file: relp, path: hit, contentType: TYPES[extname(hit).toLowerCase()] ?? "application/octet-stream" });
    return relp;
  };

  const images: ReviewImage[] = [];
  const keys = new Set<string>();
  if (!Array.isArray(raw.images) || !raw.images.length) errors.push("images must list at least one image");
  (Array.isArray(raw.images) ? raw.images : []).forEach((im: any, i: number) => {
    const at = `images[${i}]`;
    if (!im || typeof im !== "object") return errors.push(`${at} must be an object`);
    const kind = im.kind ?? "image";
    if (!["image", "strip", "audio"].includes(kind)) errors.push(`${at}.kind must be image|strip|audio`);
    if (typeof im.key !== "string" || !im.key) errors.push(`${at}.key is required`);
    else if (keys.has(im.key)) errors.push(`${at}.key "${im.key}" is used twice`);
    else keys.add(im.key);
    if (typeof im.label !== "string" || !im.label) errors.push(`${at}.label is required`);
    const out: ReviewImage = { key: String(im.key ?? ""), label: String(im.label ?? ""), kind };
    if (kind === "audio") {
      if (Array.isArray(im.options) && im.options.length) {
        out.options = im.options.map((op: any, j: number) => {
          if (typeof op?.label !== "string" || !op.label) errors.push(`${at}.options[${j}].label is required`);
          const o: { label: string; file: string; spectrogram?: string } = { label: String(op?.label ?? ""), file: resolveFile(op?.file, `${at}.options[${j}].file`) ?? "" };
          if (op?.spectrogram) o.spectrogram = resolveFile(op.spectrogram, `${at}.options[${j}].spectrogram`);
          return o;
        });
        const labels = out.options!.map((o) => o.label);
        if (new Set(labels).size !== labels.length) errors.push(`${at}.options labels must be unique`);
      } else if (im.file) out.file = resolveFile(im.file, `${at}.file`);
      else errors.push(`${at}: audio needs file or options`);
    } else {
      out.file = resolveFile(im.file, `${at}.file`);
      if (kind === "strip") {
        if (!Number.isInteger(im.frames) || im.frames < 1) errors.push(`${at}.frames must be an integer ≥ 1 for a strip`);
        if (typeof im.fps !== "number" || im.fps <= 0) errors.push(`${at}.fps must be > 0 for a strip`);
        out.frames = im.frames;
        out.fps = im.fps;
      }
    }
    images.push(out);
  });

  // checks: review.yaml first, then checks.json files (same name → file wins)
  const byName = new Map<string, Check>();
  (Array.isArray(raw.checks) ? raw.checks : []).forEach((c: unknown, i: number) => {
    if (isCheck(c)) byName.set(c.name, { name: c.name, detail: c.detail, status: c.status });
    else errors.push(`checks[${i}] needs name, detail and status pass|fail|needs_you`);
  });
  const files: string[] = [];
  walkChecks(reviewDir, files);
  for (const f of files) {
    let arr: unknown;
    try {
      arr = JSON.parse(readFileSync(f, "utf8"));
    } catch {
      errors.push(`${relative(assetDir, f)} is not valid JSON`);
      continue;
    }
    if (!Array.isArray(arr)) {
      errors.push(`${relative(assetDir, f)} must be an array of checks`);
      continue;
    }
    arr.forEach((c, i) => {
      if (isCheck(c)) byName.set(c.name, { name: c.name, detail: c.detail, status: c.status });
      else errors.push(`${relative(assetDir, f)}[${i}] needs name, detail and status`);
    });
  }

  let readback = typeof raw.readback === "string" ? raw.readback.trim() : "";
  const rb = join(assetDir, "readback.md");
  if (existsSync(rb)) readback = markdownBody(readFileSync(rb, "utf8"));
  if (["character", "enemy", "item"].includes(raw.kind) && !readback) errors.push("readback is required for visible assets (readback.md or review.yaml readback)");

  const version = Number(raw.version);
  const asset = String(raw.asset ?? "");
  const post: PreparedPost["post"] = {
    format: "review/v1",
    asset,
    title: String(raw.title ?? ""),
    kind: raw.kind,
    version,
    agentNote: typeof raw.agentNote === "string" ? raw.agentNote.trim() : "",
    images,
    checks: [...byName.values()],
    readback,
    status: "waiting",
    postedAt: now.toISOString(),
    feedback: null,
  };
  if (typeof raw.previousVersion === "string" && raw.previousVersion) post.previousVersion = raw.previousVersion;
  else if (Number.isInteger(version) && version > 1 && asset) post.previousVersion = `${asset}-v${version - 1}`;

  const docId = `${asset}-v${version}`;
  const postFile = join(reviewDir, "post.json");
  if (!errors.length) writeFileSync(postFile, JSON.stringify(post, null, 2) + "\n");
  return { docId, post, uploads, postFile, errors };
}
