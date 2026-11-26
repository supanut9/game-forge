export type Level = "error" | "warning";

export interface Finding {
  level: Level;
  message: string;
}

export type FileOutcome = "pass" | "fail" | "warn" | "skip";

export interface FileResult {
  /** Path as shown to the user (relative to cwd when possible). */
  path: string;
  /** Absolute, symlink-resolved path. */
  abs: string;
  format?: string;
  result: FileOutcome;
  findings: Finding[];
}

export interface SpecCheckReport {
  ok: boolean;
  schemasDir: string;
  files: FileResult[];
  summary: { pass: number; fail: number; warn: number; skip: number };
}

export interface SpecCheckOptions {
  cwd: string;
  /** Files or folders to check. */
  paths?: string[];
  /** Every file with a format key under root. */
  all?: boolean;
  /** Files changed vs HEAD (git status) under root; from a hub, also every game repo and task worktree. */
  changed?: boolean;
  /** Base folder for --all / --changed (default cwd). */
  root?: string;
  /** Schema folder override. */
  schemasDir?: string;
  /** Set false to skip the git-based decisions rule. */
  git?: boolean;
}

export interface Parsed {
  kind: "json" | "yaml" | "markdown" | "other";
  text: string;
  /** Parsed object: the document, or the markdown front matter. */
  data?: unknown;
  /** Markdown body after the front matter. */
  body?: string;
  error?: string;
}
