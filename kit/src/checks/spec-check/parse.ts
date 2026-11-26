import { extname } from "node:path";
import { parseDocument } from "yaml";
import type { Parsed } from "./types.ts";

export const FORMAT_RE = /^([a-z][a-z0-9-]*)\/v([0-9]+)$/;

const FRONT_MATTER_RE = /^﻿?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

export function kindOf(path: string): Parsed["kind"] {
  const ext = extname(path).toLowerCase();
  if (ext === ".json") return "json";
  if (ext === ".yaml" || ext === ".yml") return "yaml";
  if (ext === ".md" || ext === ".markdown") return "markdown";
  return "other";
}

function parseYaml(text: string): { data?: unknown; error?: string } {
  const doc = parseDocument(text, { prettyErrors: true, uniqueKeys: true });
  if (doc.errors.length) return { error: doc.errors[0]!.message.split("\n")[0] };
  return { data: doc.toJS() };
}

/** Parse a file's text by extension. Never throws; `error` is set on a syntax error. */
export function parseText(path: string, text: string): Parsed {
  const kind = kindOf(path);
  if (kind === "json") {
    try {
      return { kind, text, data: JSON.parse(text) };
    } catch (e) {
      return { kind, text, error: `invalid JSON: ${(e as Error).message}` };
    }
  }
  if (kind === "yaml") {
    const r = parseYaml(text);
    return { kind, text, ...r };
  }
  if (kind === "markdown") {
    const m = FRONT_MATTER_RE.exec(text);
    if (!m) return { kind, text, body: text };
    const r = parseYaml(m[1]!);
    return { kind, text, data: r.data, body: text.slice(m[0].length), error: r.error && `front matter: ${r.error}` };
  }
  return { kind, text };
}

/** The `format:` value of a parsed file, if it has one. */
export function formatOf(p: Parsed): string | undefined {
  const d = p.data;
  if (d && typeof d === "object" && !Array.isArray(d)) {
    const f = (d as Record<string, unknown>).format;
    if (typeof f === "string") return f;
  }
  return undefined;
}

/** For files that don't parse: does the raw text look like it declares a format? */
export function sniffFormat(text: string): string | undefined {
  const m = /^\s*"?format"?\s*:\s*"?([a-z][a-z0-9-]*\/v[0-9]+)/m.exec(text.slice(0, 4000));
  return m?.[1];
}

/** Markdown body with HTML comments and fenced code blocks blanked out (line count kept). */
export function visibleMarkdown(body: string): string {
  const blank = (s: string) => s.replace(/[^\n]/g, "");
  return body.replace(/<!--[\s\S]*?-->/g, blank).replace(/^(```|~~~)[\s\S]*?^\1[ \t]*$/gm, blank);
}

export interface Heading {
  level: number;
  text: string;
  line: number;
}

export function headingsOf(visible: string): Heading[] {
  const out: Heading[] = [];
  visible.split("\n").forEach((raw, i) => {
    const m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(raw.trimEnd());
    if (m) out.push({ level: m[1]!.length, text: raw.trim(), line: i });
  });
  return out;
}

/** Does a heading line match a required heading like "## Pitch" (prefix, case-insensitive)? */
export function headingMatches(line: string, required: string): boolean {
  const l = line.trim().toLowerCase();
  const r = required.trim().toLowerCase();
  if (!l.startsWith(r)) return false;
  const next = l.charAt(r.length);
  return next === "" || !/[a-z0-9]/.test(next);
}

/** Lines of the section under a heading, up to the next heading of the same or higher level. */
export function sectionLines(visible: string, h: Heading): string[] {
  const lines = visible.split("\n");
  const out: string[] = [];
  for (let i = h.line + 1; i < lines.length; i++) {
    const m = /^(#{1,6})\s/.exec(lines[i]!);
    if (m && m[1]!.length <= h.level) break;
    out.push(lines[i]!);
  }
  return out;
}

export const LIST_ITEM_RE = /^\s*(?:[-*+]|[0-9]+[.)])\s+\S/;
