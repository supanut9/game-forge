/** Shared shapes for review tools (review/v1, markup/v1, check results). */

export type CheckStatus = "pass" | "fail" | "needs_you";

export interface Check {
  name: string;
  detail: string;
  status: CheckStatus;
}

export const CHECK_STATUSES: readonly CheckStatus[] = ["pass", "fail", "needs_you"];

export const REVIEW_KINDS = ["character", "enemy", "item", "anim", "audio", "ui", "map"] as const;
export type ReviewKind = (typeof REVIEW_KINDS)[number];

export type ReviewImageKind = "image" | "strip" | "audio";

export interface AudioOption {
  label: string;
  file: string;
  spectrogram?: string;
}

export interface ReviewImage {
  key: string;
  label: string;
  /** image/strip: the file to upload. audio: optional when `options` is given. */
  file?: string;
  kind: ReviewImageKind;
  frames?: number;
  fps?: number;
  /** audio only: A/B options; the desk stores the pick as feedback.choices[key] = option label. */
  options?: AudioOption[];
}

export interface ReviewPost {
  format: "review/v1";
  asset: string;
  title: string;
  kind: ReviewKind;
  version: number;
  agentNote: string;
  images: ReviewImage[];
  checks: Check[];
  readback: string;
  previousVersion?: string;
}

export type MarkTool = "circle" | "arrow" | "pen";
export const MARK_TYPES = ["shape", "color", "detail", "add", "remove", "other"] as const;

export interface Mark {
  n: number;
  image: string;
  mark: MarkTool;
  type: string;
  note: string;
  region: string;
  bbox: [number, number, number, number];
  pts: [number, number][];
}

export interface Feedback {
  decision: "approve" | "changes";
  comment: string;
  at: string;
  by: string | null;
  coords?: string;
  marks: Mark[];
  markedImages: Record<string, string>;
  choices?: Record<string, string>;
}

export function summarize(checks: Check[]): { pass: number; fail: number; needs_you: number } {
  const s = { pass: 0, fail: 0, needs_you: 0 };
  for (const c of checks) s[c.status]++;
  return s;
}

export function printChecks(checks: Check[], out: (s: string) => void = (s) => console.log(s)): void {
  const tag: Record<CheckStatus, string> = { pass: "PASS", fail: "FAIL", needs_you: "YOU " };
  for (const c of checks) out(`  [${tag[c.status]}] ${c.name}: ${c.detail}`);
}
