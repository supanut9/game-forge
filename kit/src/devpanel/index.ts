// Game Forge dev panel: a browser overlay for tuning feel and catching playtest bugs.
//   ` (Backquote)  toggle the panel: a slider for every number in the live game data (±50%),
//                  a variant switcher (data/variants/*.json), "Save to data/" (dev server only).
//   F8             feedback: freeze the game, capture the recorder trace (trace/v1) + a screenshot,
//                  ask for a note, then POST it to the dev server or download a JSON file in static builds.
// Plain DOM inside a shadow root (styles can't leak in or out). Browser-only; no node imports.

export type DataTree = Record<string, any>;

/** data/variants/<id>.json — a named partial override of the game data. */
export interface Variant {
  label?: string;
  note?: string;
  /** Deep-merged onto the base data, e.g. { "feel": { "jump": { "height_tiles": 4 } } }. */
  patch: DataTree;
}

/** The slice of the kit's HeadlessGame / bridge the panel uses. */
export interface PanelGame {
  recorder?: { toTrace(): any };
  trace?(): any;
  hello?(): unknown;
  readonly frame?: number;
}

export interface FeedbackOptions {
  game: PanelGame;
  /** Canvas for the screenshot (or a getter). Default: the first <canvas> on the page. */
  canvas?: HTMLCanvasElement | (() => HTMLCanvasElement | null | undefined);
  /** true: POST to the dev server; false: download a JSON file (static / playtest builds). */
  dev?: boolean;
  /** Dev-server endpoint prefix (default "/__forge"). */
  endpoint?: string;
  /** KeyboardEvent.code that opens the feedback form (default "F8"). */
  feedbackKey?: string;
  /** Freeze / unfreeze the game loop while a form is open. */
  onPause?(paused: boolean): void;
  parent?: HTMLElement;
}

export interface DevPanelOptions extends FeedbackOptions {
  /** The live data object the game reads through ctx.data. Mutated in place. */
  data: DataTree;
  /** data key → file path relative to the game root, e.g. { feel: "data/feel.json" }. Keys without a file can't be saved. */
  files?: Record<string, string>;
  /** variant id → variant, usually from import.meta.glob("../data/variants/*.json"). */
  variants?: Record<string, Variant>;
  /** KeyboardEvent.code that toggles the panel (default "Backquote"). */
  toggleKey?: string;
  /** Called after any change to data (slider, checkbox, variant). */
  onChange?(change: { key: string; path: string[]; value: unknown } | { variant: string | null }): void;
  /** "Restart level" button; restart with the current numbers (level layout is read at reset). */
  onReset?(): void;
  /** Start open (default false). */
  open?: boolean;
}

export interface FeedbackPayload {
  /** trace/v1 plus the playtester's note and capture metadata — `game replay` accepts it as is. */
  format: "trace/v1";
  note: string;
  screenshot?: string;
  meta: { at: string; url: string; userAgent: string; frame?: number; hello?: unknown; variant?: string | null };
  [k: string]: unknown;
}

// ---------------------------------------------------------------- pure helpers (unit-tested)

const isObj = (v: unknown): v is DataTree => !!v && typeof v === "object" && !Array.isArray(v);

/** Every finite number (and boolean) in a data tree, with its path. Skips keys starting with "$" and the "spec" pointer. */
export function collectLeaves(tree: unknown, path: string[] = []): Array<{ path: string[]; value: number | boolean }> {
  const out: Array<{ path: string[]; value: number | boolean }> = [];
  if (typeof tree === "number" && Number.isFinite(tree)) out.push({ path, value: tree });
  else if (typeof tree === "boolean") out.push({ path, value: tree });
  else if (Array.isArray(tree)) tree.forEach((v, i) => out.push(...collectLeaves(v, [...path, String(i)])));
  else if (isObj(tree))
    for (const [k, v] of Object.entries(tree)) {
      if (k.startsWith("$") || k === "spec") continue;
      out.push(...collectLeaves(v, [...path, k]));
    }
  return out;
}

/** Slider range: ±50% around the value. Integers step by 1; zero gets [-1, 1]. */
export function sliderRange(v: number): { min: number; max: number; step: number } {
  if (v === 0) return { min: -1, max: 1, step: 0.01 };
  const a = v * 0.5;
  const b = v * 1.5;
  const min = Math.min(a, b);
  const max = Math.max(a, b);
  if (Number.isInteger(v)) return { min: Math.floor(min), max: Math.ceil(max), step: 1 };
  const mag = Math.abs(v);
  const step = 10 ** Math.floor(Math.log10(mag / 100));
  return { min: roundTo(min, step), max: roundTo(max, step), step };
}

function roundTo(v: number, step: number) {
  const digits = Math.max(0, -Math.floor(Math.log10(step)));
  return Number(v.toFixed(Math.min(digits, 12)));
}

export function getAt(tree: DataTree, path: string[]): unknown {
  let o: any = tree;
  for (const k of path) o = o?.[k];
  return o;
}

export function setAt(tree: DataTree, path: string[], value: unknown) {
  let o: any = tree;
  for (const k of path.slice(0, -1)) o = o[k];
  o[path[path.length - 1]!] = value;
}

/** Deep-merge `patch` into `target` in place (objects merge, everything else replaces). */
export function deepMerge(target: DataTree, patch: DataTree): DataTree {
  for (const [k, v] of Object.entries(patch)) {
    if (isObj(v) && isObj(target[k])) deepMerge(target[k], v);
    else target[k] = clone(v);
  }
  return target;
}

/** Make `target` deep-equal `source` while keeping the same top-level object (the game holds a reference to it). */
export function replaceInPlace(target: DataTree, source: DataTree) {
  for (const k of Object.keys(target)) if (!(k in source)) delete target[k];
  for (const [k, v] of Object.entries(source)) target[k] = clone(v);
}

const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/** Build the feedback document: the recorder's trace/v1 + note + screenshot + metadata. */
export function buildFeedback(o: { trace: any; note: string; screenshot?: string; meta: FeedbackPayload["meta"] }): FeedbackPayload {
  const trace = isObj(o.trace) && o.trace.format === "trace/v1" ? o.trace : { format: "trace/v1", game: "unknown", seed: 0, frames: [] };
  return { ...trace, format: "trace/v1", note: o.note, ...(o.screenshot ? { screenshot: o.screenshot } : {}), meta: o.meta };
}

// ---------------------------------------------------------------- DOM

const CSS = `
:host { all: initial; }
.gf { position: fixed; inset: 0; pointer-events: none; z-index: 2147483000;
  font: 12px/1.4 ui-monospace, "SF Mono", Menlo, Consolas, monospace; color: #e8ebf2; }
.gf * { box-sizing: border-box; }
.panel { pointer-events: auto; position: absolute; top: 8px; right: 8px; width: min(380px, calc(100vw - 16px));
  max-height: calc(100vh - 16px); display: flex; flex-direction: column; background: #141821f2;
  border: 1px solid #39425a; border-radius: 8px; box-shadow: 0 8px 28px #0008; }
.panel[hidden] { display: none; }
.head { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-bottom: 1px solid #2a3144; }
.head b { flex: 1; font-size: 12px; letter-spacing: .04em; }
.body { overflow: auto; padding: 6px 10px 10px; }
.foot { display: flex; gap: 6px; flex-wrap: wrap; padding: 8px 10px; border-top: 1px solid #2a3144; align-items: center; }
.status { flex: 1 1 100%; color: #9aa3b8; min-height: 1.4em; }
.status.err { color: #ff8a8a; }
button, select { font: inherit; color: #e8ebf2; background: #232a3b; border: 1px solid #3d4760; border-radius: 5px; padding: 4px 9px; cursor: pointer; }
button:hover, select:hover { border-color: #6f86a8; }
button.primary { background: #ffd27a; color: #141821; border-color: #ffd27a; font-weight: 600; }
button:focus-visible, select:focus-visible, input:focus-visible, textarea:focus-visible { outline: 2px solid #ffd27a; outline-offset: 1px; }
details { border-top: 1px solid #222838; padding: 4px 0; }
summary { cursor: pointer; padding: 4px 0; color: #ffd27a; }
.row { display: grid; grid-template-columns: 1fr 108px 64px; gap: 6px; align-items: center; padding: 2px 0; }
.row label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #c7cede; }
.row.changed label { color: #ffd27a; }
.row input[type=range] { width: 100%; accent-color: #ffd27a; }
.row input[type=number] { width: 100%; font: inherit; color: #e8ebf2; background: #0e121b; border: 1px solid #39425a; border-radius: 4px; padding: 2px 4px; }
.vnote { color: #9aa3b8; padding: 2px 0 6px; }
.modal { pointer-events: auto; position: absolute; inset: 0; display: grid; place-items: center; background: #0009; }
.modal[hidden] { display: none; }
.card { width: min(520px, calc(100vw - 24px)); background: #141821; border: 1px solid #39425a; border-radius: 10px; padding: 14px; display: grid; gap: 10px; }
.card h2 { margin: 0; font-size: 14px; color: #ffd27a; }
.card img { width: 100%; border-radius: 6px; border: 1px solid #2a3144; background: #000; }
.card textarea { width: 100%; min-height: 90px; resize: vertical; font: inherit; color: #e8ebf2; background: #0e121b; border: 1px solid #39425a; border-radius: 6px; padding: 8px; }
.card .actions { display: flex; gap: 8px; justify-content: flex-end; align-items: center; }
.card .hint { flex: 1; color: #9aa3b8; }
.toast { position: absolute; left: 50%; bottom: 16px; transform: translateX(-50%); background: #232a3b; border: 1px solid #3d4760; border-radius: 6px; padding: 6px 12px; pointer-events: none; }
.toast[hidden] { display: none; }
`;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: Array<Node | string>) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}

function isTyping(e: KeyboardEvent) {
  const path = e.composedPath();
  return path.some((n) => n instanceof HTMLElement && (n.tagName === "TEXTAREA" || (n.tagName === "INPUT" && (n as HTMLInputElement).type !== "range") || n.isContentEditable));
}

interface Shell {
  host: HTMLElement;
  root: HTMLElement;
  toast(msg: string): void;
  destroy(): void;
}

function makeShell(parent: HTMLElement): Shell {
  const host = document.createElement("gf-devpanel");
  const shadow = host.attachShadow({ mode: "open" });
  shadow.append(h("style", {}, CSS));
  const root = h("div", { class: "gf" });
  const toastEl = h("div", { class: "toast", role: "status", hidden: "" });
  root.append(toastEl);
  shadow.append(root);
  // Keys typed inside the overlay must not reach the game's window listeners.
  for (const t of ["keydown", "keyup"]) host.addEventListener(t, (e) => e.stopPropagation());
  parent.append(host);
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    host,
    root,
    toast(msg) {
      toastEl.textContent = msg;
      toastEl.hidden = false;
      clearTimeout(timer);
      timer = setTimeout(() => (toastEl.hidden = true), 3500);
    },
    destroy: () => host.remove(),
  };
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = h("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function postJson(url: string, body: unknown): Promise<any> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const text = await res.text();
  let json: any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { error: text };
  }
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json;
}

// ---------------------------------------------------------------- feedback key

interface FeedbackController {
  capture(): void;
  isOpen(): boolean;
  destroy(): void;
}

function mountFeedback(shell: Shell, o: FeedbackOptions, getVariant: () => string | null): FeedbackController {
  const endpoint = o.endpoint ?? "/__forge";
  const key = o.feedbackKey ?? "F8";
  const img = h("img", { alt: "Screenshot captured when you pressed the feedback key" });
  const note = h("textarea", { placeholder: "What happened? What did you expect?", "aria-label": "Feedback note" });
  const send = h("button", { class: "primary", type: "button" }, o.dev ? "Send" : "Download");
  const cancel = h("button", { type: "button" }, "Cancel");
  const hint = h("span", { class: "hint" }, o.dev ? "Saves traces/feedback-<n>.json" : "Saves a file you can send to the developer");
  const card = h("div", { class: "card", role: "dialog", "aria-modal": "true", "aria-label": "Playtest feedback" },
    h("h2", {}, "Playtest feedback"), img, note, h("div", { class: "actions" }, hint, cancel, send));
  const modal = h("div", { class: "modal", hidden: "" }, card);
  shell.root.append(modal);

  let pending: { trace: any; screenshot?: string; frame?: number } | null = null;

  const canvas = () => (typeof o.canvas === "function" ? o.canvas() : (o.canvas ?? document.querySelector("canvas")));
  const close = () => {
    modal.hidden = true;
    pending = null;
    o.onPause?.(false);
  };

  const capture = () => {
    if (!modal.hidden) return;
    o.onPause?.(true);
    let trace: any = null;
    try {
      trace = o.game.recorder?.toTrace() ?? o.game.trace?.() ?? null;
    } catch (e) {
      console.warn("[devpanel] could not read the trace:", e);
    }
    let screenshot: string | undefined;
    try {
      screenshot = canvas()?.toDataURL("image/png");
    } catch (e) {
      console.warn("[devpanel] could not capture the canvas:", e);
    }
    pending = { trace, screenshot, frame: o.game.frame };
    if (screenshot) img.src = screenshot;
    img.hidden = !screenshot;
    note.value = "";
    modal.hidden = false;
    note.focus();
  };

  const submit = async () => {
    if (!pending) return;
    let hello: unknown;
    try {
      hello = o.game.hello?.();
    } catch {
      hello = undefined;
    }
    const doc = buildFeedback({
      trace: pending.trace,
      note: note.value.trim(),
      screenshot: pending.screenshot,
      meta: { at: new Date().toISOString(), url: location.href, userAgent: navigator.userAgent, frame: pending.frame, hello, variant: getVariant() },
    });
    const fallback = () => {
      const stamp = doc.meta.at.replace(/[:.]/g, "-");
      download(`feedback-${String(doc.game ?? "game")}-${stamp}.json`, JSON.stringify(doc, null, 2));
      shell.toast("Feedback downloaded — send the file to the developer.");
    };
    send.disabled = true;
    try {
      if (o.dev) {
        try {
          const r = await postJson(`${endpoint}/feedback`, doc);
          shell.toast(`Saved ${r.trace}${r.screenshot ? ` + ${r.screenshot}` : ""}`);
        } catch (e) {
          console.warn("[devpanel] dev server rejected feedback, downloading instead:", e);
          fallback();
        }
      } else fallback();
      close();
    } finally {
      send.disabled = false;
    }
  };

  send.addEventListener("click", () => void submit());
  cancel.addEventListener("click", close);
  card.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit();
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.code === key && !e.repeat) {
      e.preventDefault();
      capture();
    }
  };
  window.addEventListener("keydown", onKey);
  return { capture, isOpen: () => !modal.hidden, destroy: () => window.removeEventListener("keydown", onKey) };
}

/** Feedback key only (static / playtest builds). */
export function mountFeedbackKey(o: FeedbackOptions) {
  const shell = makeShell(o.parent ?? document.body);
  const fb = mountFeedback(shell, { ...o, dev: o.dev ?? false }, () => null);
  return {
    capture: fb.capture,
    destroy() {
      fb.destroy();
      shell.destroy();
    },
  };
}

// ---------------------------------------------------------------- panel

export function mountDevPanel(o: DevPanelOptions) {
  const endpoint = o.endpoint ?? "/__forge";
  const toggleKey = o.toggleKey ?? "Backquote";
  const dev = o.dev ?? true;
  const shell = makeShell(o.parent ?? document.body);
  const variants = o.variants ?? {};
  const files = o.files ?? {};

  // `base` = data as loaded (or as last saved); variants apply on top of it; sliders range around it.
  let base: DataTree = clone(o.data);
  let saved: DataTree = clone(o.data);
  let variant: string | null = null;

  const status = h("div", { class: "status", role: "status" });
  const setStatus = (msg: string, err = false) => {
    status.textContent = msg;
    status.classList.toggle("err", err);
  };

  const variantSel = h("select", { "aria-label": "Variant" }, h("option", { value: "" }, "base data"));
  for (const [id, v] of Object.entries(variants)) variantSel.append(h("option", { value: id }, v.label ? `${id} — ${v.label}` : id));
  const variantNote = h("div", { class: "vnote" });
  const closeBtn = h("button", { type: "button", "aria-label": "Close dev panel" }, "×");
  const body = h("div", { class: "body" });
  const saveBtn = h("button", { class: "primary", type: "button" }, "Save to data/");
  const revertBtn = h("button", { type: "button" }, "Revert");
  const resetBtn = h("button", { type: "button" }, "Restart level");
  const fbBtn = h("button", { type: "button" }, "Feedback (F8)");
  const panel = h("section", { class: "panel", "aria-label": "Game Forge dev panel" },
    h("div", { class: "head" }, h("b", {}, "DEV PANEL  ` to toggle"), closeBtn),
    h("div", { class: "body" }, Object.keys(variants).length ? variantSel : "", variantNote),
    body,
    h("div", { class: "foot" }, saveBtn, revertBtn, o.onReset ? resetBtn : "", fbBtn, status));
  if (!o.open) panel.hidden = true;
  if (!dev) saveBtn.disabled = true;
  shell.root.prepend(panel);

  const fb = mountFeedback(shell, { ...o, dev }, () => variant);

  const changed = (key: string, path: string[], value: unknown) => o.onChange?.({ key, path, value });

  const render = () => {
    body.replaceChildren();
    for (const key of Object.keys(o.data)) {
      const leaves = collectLeaves(o.data[key]);
      if (!leaves.length) continue;
      const det = h("details", {});
      if (key === "feel" || Object.keys(o.data).length === 1) det.open = true;
      det.append(h("summary", {}, files[key] ? `${key}  ·  ${files[key]}` : key));
      for (const leaf of leaves) {
        const label = leaf.path.join(".") || key;
        const full = [key, ...leaf.path];
        const baseVal = getAt(base, full);
        const row = h("div", { class: "row" });
        const lab = h("label", { title: label }, label);
        const mark = () => row.classList.toggle("changed", getAt(o.data, full) !== getAt(saved, full));
        if (typeof leaf.value === "boolean") {
          const cb = h("input", { type: "checkbox", "aria-label": label });
          cb.checked = leaf.value;
          cb.addEventListener("change", () => {
            setAt(o.data, full, cb.checked);
            mark();
            changed(key, leaf.path, cb.checked);
          });
          row.append(lab, cb, h("span"));
        } else {
          const r = sliderRange(typeof baseVal === "number" ? baseVal : leaf.value);
          const lo = Math.min(r.min, leaf.value);
          const hi = Math.max(r.max, leaf.value);
          const range = h("input", { type: "range", min: String(lo), max: String(hi), step: String(r.step), "aria-label": label });
          const num = h("input", { type: "number", step: String(r.step), "aria-label": `${label} value` });
          range.value = num.value = String(leaf.value);
          const apply = (v: number) => {
            if (!Number.isFinite(v)) return;
            setAt(o.data, full, v);
            range.value = num.value = String(v);
            mark();
            changed(key, leaf.path, v);
          };
          range.addEventListener("input", () => apply(Number(range.value)));
          num.addEventListener("change", () => apply(Number(num.value)));
          row.append(lab, range, num);
        }
        mark();
        det.append(row);
      }
      body.append(det);
    }
  };

  const applyVariant = (id: string | null) => {
    replaceInPlace(o.data, base);
    variant = id && variants[id] ? id : null;
    if (variant) deepMerge(o.data, variants[variant]!.patch ?? {});
    variantSel.value = variant ?? "";
    variantNote.textContent = variant ? (variants[variant]!.note ?? "") : "";
    render();
    o.onChange?.({ variant });
    setStatus(variant ? `Variant ${variant} applied (not saved).` : "Base data.");
  };

  const save = async () => {
    const dirty = Object.keys(o.data).filter((k) => files[k] && JSON.stringify(o.data[k]) !== JSON.stringify(saved[k]));
    if (!dirty.length) return setStatus("Nothing changed since the last save.");
    saveBtn.disabled = true;
    try {
      for (const k of dirty) await postJson(`${endpoint}/save`, { file: files[k], json: o.data[k] });
      saved = clone(o.data);
      base = clone(o.data);
      setStatus(`Saved ${dirty.map((k) => files[k]).join(", ")}${variant ? ` (variant ${variant})` : ""}. Update the design file it points to.`);
      render();
    } catch (e) {
      setStatus(`Save failed: ${(e as Error).message}`, true);
    } finally {
      saveBtn.disabled = !dev;
    }
  };

  const open = () => {
    panel.hidden = false;
  };
  const close = () => {
    panel.hidden = true;
  };
  const toggle = () => (panel.hidden ? open() : close());

  variantSel.addEventListener("change", () => applyVariant(variantSel.value || null));
  closeBtn.addEventListener("click", close);
  saveBtn.addEventListener("click", () => void save());
  revertBtn.addEventListener("click", () => {
    base = clone(saved);
    applyVariant(null);
    setStatus("Reverted to the last saved data.");
  });
  resetBtn.addEventListener("click", () => o.onReset?.());
  fbBtn.addEventListener("click", () => fb.capture());

  const onKey = (e: KeyboardEvent) => {
    if (e.code !== toggleKey || e.repeat || isTyping(e)) return;
    e.preventDefault();
    toggle();
  };
  window.addEventListener("keydown", onKey);

  render();
  setStatus(dev ? "Drag a slider; the game uses it on the next frame." : "Static build: changes can't be saved.");

  return {
    open,
    close,
    toggle,
    applyVariant,
    save,
    feedback: () => fb.capture(),
    get variant() {
      return variant;
    },
    destroy() {
      window.removeEventListener("keydown", onKey);
      fb.destroy();
      shell.destroy();
    },
  };
}

export type DevPanel = ReturnType<typeof mountDevPanel>;
