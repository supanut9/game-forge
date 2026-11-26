/**
 * `forge review apply <assetDir>`: review/feedback.json (markup/v1, saved from the desk doc) →
 * review/fixes.md, a numbered fix list the agent works through before posting the next version.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Feedback, type Mark, MARK_TYPES } from "./types.ts";

export interface AppliedFeedback {
  feedback: Feedback;
  fixesFile: string;
  markdown: string;
  errors: string[];
}

/** Validate a markup/v1 feedback object. Returns a list of problems (empty = valid). */
export function validateFeedback(fb: unknown): string[] {
  const e: string[] = [];
  if (!fb || typeof fb !== "object") return ["feedback must be an object"];
  const f = fb as Record<string, any>;
  if (f.decision !== "approve" && f.decision !== "changes") e.push(`decision must be "approve" or "changes"`);
  if (f.comment !== undefined && typeof f.comment !== "string") e.push("comment must be a string");
  if (typeof f.at !== "string" || Number.isNaN(Date.parse(f.at))) e.push("at must be an ISO date string");
  if (f.by !== undefined && f.by !== null && typeof f.by !== "string") e.push("by must be a string or null");
  if (!Array.isArray(f.marks)) e.push("marks must be an array");
  else
    f.marks.forEach((m: any, i: number) => {
      const at = `marks[${i}]`;
      if (!m || typeof m !== "object") return e.push(`${at} must be an object`);
      if (!Number.isInteger(m.n) || m.n < 1) e.push(`${at}.n must be an integer ≥ 1`);
      if (typeof m.image !== "string" || !m.image) e.push(`${at}.image is required`);
      if (!["circle", "arrow", "pen"].includes(m.mark)) e.push(`${at}.mark must be circle|arrow|pen`);
      if (!(MARK_TYPES as readonly string[]).includes(m.type)) e.push(`${at}.type must be one of ${MARK_TYPES.join("|")}`);
      if (typeof m.note !== "string") e.push(`${at}.note must be a string`);
      if (typeof m.region !== "string") e.push(`${at}.region must be a string`);
      if (!Array.isArray(m.bbox) || m.bbox.length !== 4 || !m.bbox.every((v: unknown) => typeof v === "number" && v >= -0.001 && v <= 1.001)) e.push(`${at}.bbox must be [x, y, w, h] normalized 0-1`);
      if (!Array.isArray(m.pts) || m.pts.length < 1 || !m.pts.every((p: unknown) => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === "number"))) e.push(`${at}.pts must be [[x, y], …]`);
    });
  if (f.markedImages !== undefined && (typeof f.markedImages !== "object" || f.markedImages === null || Array.isArray(f.markedImages))) e.push("markedImages must be an object");
  if (f.choices !== undefined && f.choices !== null && (typeof f.choices !== "object" || Array.isArray(f.choices) || !Object.values(f.choices).every((v) => typeof v === "string"))) e.push("choices must map image key → option label");
  if (f.decision === "changes" && Array.isArray(f.marks) && !f.marks.length && !String(f.comment ?? "").trim()) e.push("changes requested with no marks and no comment");
  return e;
}

/** Accepts either the feedback object or the whole desk doc ({ …, feedback }). */
export function extractFeedback(json: any): { feedback: unknown; doc: Record<string, any> | null } {
  if (json && typeof json === "object" && "decision" in json) return { feedback: json, doc: null };
  if (json && typeof json === "object" && json.feedback) return { feedback: json.feedback, doc: json };
  return { feedback: json, doc: null };
}

export function fixesMarkdown(fb: Feedback, opts: { asset?: string; version?: number; labels?: Record<string, string> } = {}): string {
  const label = (k: string) => (opts.labels?.[k] ? `${opts.labels[k]} (\`${k}\`)` : `\`${k}\``);
  const marks = [...fb.marks].sort((a, b) => a.n - b.n);
  const lines: string[] = [];
  const title = opts.asset ? `${opts.asset}${opts.version ? ` v${opts.version}` : ""}` : "review";
  lines.push(`# Fixes · ${title}`, "");
  lines.push(`- Decision: **${fb.decision === "approve" ? "approved" : "changes requested"}**`);
  lines.push(`- At: ${fb.at}${fb.by ? ` · by ${fb.by}` : ""}`);
  lines.push(`- Marks: ${marks.length}`, "");
  lines.push("## Comment", "", fb.comment?.trim() ? fb.comment.trim() : "_(none)_", "");
  if (fb.choices && Object.keys(fb.choices).length) {
    lines.push("## Choices", "");
    for (const [k, v] of Object.entries(fb.choices)) lines.push(`- ${label(k)}: **${v}**`);
    lines.push("");
  }
  if (fb.decision === "approve" && !marks.length) {
    lines.push("Approved with no fixes. Lock these renders as the new baseline and record `desk:<doc id>` as the approval.", "");
    return lines.join("\n");
  }
  lines.push("## Fix list", "");
  if (!marks.length) lines.push("No marks; work from the comment above.", "");
  marks.forEach((m: Mark) => {
    const [x, y, w, h] = m.bbox;
    lines.push(`${m.n}. **${m.type}** on ${label(m.image)} · ${m.region} · ${m.mark} · bbox x=${x} y=${y} w=${w} h=${h}`);
    lines.push(`   ${m.note.trim() || "_(no note)_"}`);
    const marked = fb.markedImages?.[m.image];
    if (marked) lines.push(`   marked image: asset \`${marked}\``);
  });
  lines.push("", "Coordinates are normalized 0-1 from the image's top-left. Fix every item, re-run the checks, then post the next version.", "");
  return lines.join("\n");
}

export function applyFeedback(assetDirIn: string): AppliedFeedback {
  const assetDir = resolve(assetDirIn);
  const file = join(assetDir, "review", "feedback.json");
  if (!existsSync(file)) throw new Error(`missing ${file} (save the desk doc's feedback there first)`);
  const json = JSON.parse(readFileSync(file, "utf8"));
  const { feedback, doc } = extractFeedback(json);
  const errors = validateFeedback(feedback);
  const fb = feedback as Feedback;
  const fixesFile = join(assetDir, "review", "fixes.md");
  if (errors.length) return { feedback: fb, fixesFile, markdown: "", errors };
  // labels from the doc or the local post.json
  let labels: Record<string, string> | undefined;
  let asset: string | undefined;
  let version: number | undefined;
  const src = doc ?? (existsSync(join(assetDir, "review", "post.json")) ? JSON.parse(readFileSync(join(assetDir, "review", "post.json"), "utf8")) : null);
  if (src && Array.isArray(src.images)) {
    labels = {};
    for (const im of src.images) if (im && typeof im.key === "string") labels[im.key] = String(im.label ?? im.key);
    asset = typeof src.asset === "string" ? src.asset : undefined;
    version = typeof src.version === "number" ? src.version : undefined;
  }
  const markdown = fixesMarkdown(fb, { asset, version, labels });
  writeFileSync(fixesFile, markdown);
  return { feedback: fb, fixesFile, markdown, errors };
}
