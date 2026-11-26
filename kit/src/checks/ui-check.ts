/**
 * UI checks on the game's UI nodes (GameDefinition.ui()): text overflow, WCAG contrast,
 * minimum font size, pseudo-localization (+30% text) overflow, touch target size and
 * unreachable / broken screen links. Pure function; `game ui-check` wires it to a game.
 */
import type { UiNode } from "../core/types.ts";
import type { Check } from "../review/types.ts";

export interface UiRules {
  /** WCAG contrast for normal text (default 4.5) */
  minContrast?: number;
  /** contrast for large text, fontPx >= largeTextPx (default 3) */
  minContrastLarge?: number;
  largeTextPx?: number;
  /** minimum font size in px at 1x (default 8) */
  minFontPx?: number;
  /** average glyph width as a fraction of font size (default 0.55) */
  charWidth?: number;
  /** line height as a multiple of font size (default 1.2) */
  lineHeight?: number;
  /** pseudo-localization growth factor (default 1.3) */
  pseudoLocFactor?: number;
  /** font size when a text node has none (default 16) */
  defaultFontPx?: number;
  /** minimum touch target edge for nodes with links; 0/undefined = not checked */
  minTouchPx?: number;
  /** start screen for reachability (default: screen of the first node) */
  startScreen?: string;
  /** extra known screens (e.g. from design/ui/*.yaml) that must be reachable */
  screens?: string[];
}

export type UiRule = "overflow" | "contrast" | "font" | "pseudo-loc" | "touch" | "link" | "unreachable";

export interface UiIssue {
  node?: string;
  screen?: string;
  rule: UiRule;
  detail: string;
}

export interface UiReport {
  ok: boolean;
  checks: Check[];
  issues: UiIssue[];
}

/** Count of visible glyphs (combining marks such as Thai vowel/tone marks take no width). */
export function glyphCount(text: string): number {
  return text.replace(/\p{M}/gu, "").length;
}

/** Estimated lines needed to fit `text` in `w` px, greedy word wrap (no-space scripts wrap per glyph). */
export function linesNeeded(text: string, w: number, fontPx: number, charWidth = 0.55): { lines: number; wordTooWide: boolean } {
  const gw = fontPx * charWidth;
  const perLine = Math.max(1, Math.floor(w / gw));
  let lines = 0;
  let wordTooWide = false;
  for (const para of text.split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines++;
      continue;
    }
    let cur = 0;
    lines++;
    for (const word of words) {
      const n = glyphCount(word);
      if (n > perLine) {
        // scripts without spaces (Thai, CJK) or long words break per glyph
        if (!/[฀-๿　-鿿가-힯]/.test(word)) wordTooWide = true;
        const need = cur ? cur + 1 + n : n;
        lines += Math.ceil(need / perLine) - 1;
        cur = need % perLine || perLine;
        continue;
      }
      const need = cur ? cur + 1 + n : n;
      if (need > perLine) {
        lines++;
        cur = n;
      } else cur = need;
    }
  }
  return { lines, wordTooWide };
}

export interface OverflowResult {
  overflow: boolean;
  textPx: number;
  linesNeeded: number;
  linesAvailable: number;
}

export function estimateOverflow(text: string, w: number, h: number, fontPx: number, charWidth = 0.55, lineHeight = 1.2): OverflowResult {
  const textPx = glyphCount(text.replace(/\n/g, " ")) * fontPx * charWidth;
  const linesAvailable = Math.max(1, Math.floor(h / (fontPx * lineHeight)));
  if (linesAvailable === 1 && !text.includes("\n")) {
    return { overflow: textPx > w, textPx, linesNeeded: textPx > w ? Math.ceil(textPx / Math.max(1, w)) : 1, linesAvailable };
  }
  const { lines, wordTooWide } = linesNeeded(text, w, fontPx, charWidth);
  return { overflow: wordTooWide || lines > linesAvailable, textPx, linesNeeded: lines, linesAvailable };
}

/** Pseudo-localize: stretch the text by `factor` (pads each word proportionally, keeps spaces). */
export function pseudoLocalize(text: string, factor = 1.3): string {
  const n = glyphCount(text);
  const extra = Math.ceil(n * factor) - n;
  if (extra <= 0) return text;
  const words = text.split(" ");
  const nonEmpty = words.filter(Boolean).length || 1;
  let left = extra;
  return words
    .map((w) => {
      if (!w || left <= 0) return w;
      const add = Math.min(left, Math.ceil(extra / nonEmpty));
      left -= add;
      return w + "~".repeat(add);
    })
    .join(" ");
}

// ---------- colour ----------

export function parseColor(c: string): [number, number, number, number] | null {
  const s = c.trim().toLowerCase();
  let m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (m) {
    let h = m[1]!;
    if (h.length <= 4) h = h.split("").map((x) => x + x).join("");
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
  }
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(s);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
  const named: Record<string, [number, number, number, number]> = { white: [255, 255, 255, 1], black: [0, 0, 0, 1], transparent: [0, 0, 0, 0] };
  return named[s] ?? null;
}

function lin(v: number): number {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(rgb: [number, number, number, ...number[]]): number {
  return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
}

/** WCAG 2.x contrast ratio; a translucent fg is composited over bg first. */
export function contrastRatio(fg: string, bg: string): number | null {
  const f = parseColor(fg), b = parseColor(bg);
  if (!f || !b) return null;
  const a = f[3];
  const comp: [number, number, number] = [f[0] * a + b[0] * (1 - a), f[1] * a + b[1] * (1 - a), f[2] * a + b[2] * (1 - a)];
  const l1 = relativeLuminance(comp), l2 = relativeLuminance([b[0], b[1], b[2]]);
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

// ---------- main ----------

export function checkUi(nodes: UiNode[], rules: UiRules = {}): UiReport {
  const r = {
    minContrast: rules.minContrast ?? 4.5,
    minContrastLarge: rules.minContrastLarge ?? 3,
    largeTextPx: rules.largeTextPx ?? 24,
    minFontPx: rules.minFontPx ?? 8,
    charWidth: rules.charWidth ?? 0.55,
    lineHeight: rules.lineHeight ?? 1.2,
    pseudo: rules.pseudoLocFactor ?? 1.3,
    defaultFontPx: rules.defaultFontPx ?? 16,
    minTouchPx: rules.minTouchPx ?? 0,
  };
  const issues: UiIssue[] = [];
  const texts = nodes.filter((n) => typeof n.text === "string" && n.text.trim() !== "");

  for (const n of texts) {
    const fontPx = n.fontPx ?? r.defaultFontPx;
    const text = n.text!;
    const o = estimateOverflow(text, n.w, n.h, fontPx, r.charWidth, r.lineHeight);
    if (o.overflow) {
      issues.push({ node: n.id, screen: n.screen, rule: "overflow", detail: `"${short(text)}" needs ~${Math.round(o.textPx)}px / ${o.linesNeeded} line(s), box ${n.w}×${n.h} fits ${o.linesAvailable}` });
    } else {
      const p = estimateOverflow(pseudoLocalize(text, r.pseudo), n.w, n.h, fontPx, r.charWidth, r.lineHeight);
      if (p.overflow) issues.push({ node: n.id, screen: n.screen, rule: "pseudo-loc", detail: `+${Math.round((r.pseudo - 1) * 100)}% text overflows: ~${Math.round(p.textPx)}px / ${p.linesNeeded} line(s), box ${n.w}×${n.h}` });
    }
    if (fontPx < r.minFontPx) issues.push({ node: n.id, screen: n.screen, rule: "font", detail: `${fontPx}px < minimum ${r.minFontPx}px` });
    if (n.fg && n.bg) {
      const cr = contrastRatio(n.fg, n.bg);
      const need = fontPx >= r.largeTextPx ? r.minContrastLarge : r.minContrast;
      if (cr === null) issues.push({ node: n.id, screen: n.screen, rule: "contrast", detail: `can't parse colors fg ${n.fg} / bg ${n.bg}` });
      else if (cr + 1e-9 < need) issues.push({ node: n.id, screen: n.screen, rule: "contrast", detail: `${cr.toFixed(2)}:1 < ${need}:1 (${n.fg} on ${n.bg})` });
    }
  }

  if (r.minTouchPx > 0) {
    for (const n of nodes) {
      if (n.links?.length && Math.min(n.w, n.h) < r.minTouchPx) issues.push({ node: n.id, screen: n.screen, rule: "touch", detail: `${n.w}×${n.h} < ${r.minTouchPx}px touch target` });
    }
  }

  // ---- screen graph ----
  const screens = new Set<string>(rules.screens ?? []);
  for (const n of nodes) if (n.screen) screens.add(n.screen);
  const edges = new Map<string, Set<string>>();
  for (const n of nodes) {
    for (const l of n.links ?? []) {
      if (!screens.has(l)) issues.push({ node: n.id, screen: n.screen, rule: "link", detail: `links to unknown screen "${l}"` });
      if (n.screen) {
        if (!edges.has(n.screen)) edges.set(n.screen, new Set());
        edges.get(n.screen)!.add(l);
      }
    }
  }
  const start = rules.startScreen ?? nodes.find((n) => n.screen)?.screen;
  let unreachable: string[] = [];
  if (start && screens.size > 1) {
    const seen = new Set([start]);
    const q = [start];
    while (q.length) for (const nx of edges.get(q.shift()!) ?? []) if (!seen.has(nx)) (seen.add(nx), q.push(nx));
    unreachable = [...screens].filter((s) => !seen.has(s)).sort();
    for (const s of unreachable) issues.push({ screen: s, rule: "unreachable", detail: `screen "${s}" can't be reached from "${start}"` });
  }

  const by = (rule: UiRule) => issues.filter((i) => i.rule === rule);
  const list = (xs: UiIssue[]) => xs.slice(0, 4).map((i) => `${i.node ?? i.screen}: ${i.detail}`).join(" · ") + (xs.length > 4 ? ` · +${xs.length - 4} more` : "");
  const mk = (name: string, rule: UiRule, okDetail: string): Check => {
    const xs = by(rule);
    return { name, detail: xs.length ? list(xs) : okDetail, status: xs.length ? "fail" : "pass" };
  };
  const contrasted = texts.filter((n) => n.fg && n.bg).length;
  const checks: Check[] = [
    mk("Text overflow", "overflow", `${texts.length} text nodes fit`),
    mk("Contrast", "contrast", contrasted ? `${contrasted} text nodes ≥ ${r.minContrast}:1 (large ≥ ${r.minContrastLarge}:1)` : "no fg/bg colors on text nodes"),
    mk("Minimum text size", "font", `all text ≥ ${r.minFontPx}px`),
    mk("Pseudo-localization", "pseudo-loc", `+${Math.round((r.pseudo - 1) * 100)}% text still fits`),
    mk("Flow links", "link", "every link points at a known screen"),
    mk("Screens reachable", "unreachable", start ? `${screens.size} screen(s) reachable from "${start}"` : "no screens declared"),
  ];
  if (r.minTouchPx > 0) checks.push(mk("Touch targets", "touch", `linked nodes ≥ ${r.minTouchPx}px`));
  if (contrasted < texts.length) {
    const c = checks[1]!;
    if (c.status === "pass") c.detail += ` · ${texts.length - contrasted} text node(s) without fg/bg not checked`;
  }
  return { ok: issues.length === 0, checks, issues };
}

function short(s: string): string {
  const t = s.replace(/\s+/g, " ");
  return t.length > 32 ? t.slice(0, 31) + "…" : t;
}
