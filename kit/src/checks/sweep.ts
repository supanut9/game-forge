// Balance sweep: run N seeded bot games headless and aggregate def.metrics. Compares to a saved baseline.
import type { GameData, GameDefinition } from "../core/types.ts";
import { createRng } from "../core/rng.ts";
import { createHeadless } from "../adapters/ts-core/index.ts";

export interface SweepOptions {
  /** Number of seeds (1..N from startSeed) or an explicit list. */
  seeds: number | number[];
  maxFrames: number;
  level?: string;
  startSeed?: number;
  data?: GameData;
}

export interface SweepRun {
  seed: number;
  frames: number;
  done: boolean;
  metrics: Record<string, number>;
}

export interface MetricStats {
  mean: number;
  p10: number;
  p50: number;
  p90: number;
  min: number;
  max: number;
}

export interface SweepReport {
  format: "sweep/v1";
  game: string;
  level: string | null;
  seeds: number;
  maxFrames: number;
  /** Share of runs where def.done() became true before maxFrames. */
  doneRate: number;
  metrics: Record<string, MetricStats>;
  runs: SweepRun[];
}

export interface SweepShift {
  metric: string;
  stat: "mean" | "p50";
  baseline: number;
  current: number;
  /** Relative change, e.g. 0.2 = +20%. */
  change: number;
}

/** Salt so the bot's RNG stream never overlaps the game's RNG for the same seed. */
const BOT_SALT = 0x5bd1e995;

export function runSweep(def: GameDefinition, opts: SweepOptions): SweepReport {
  if (!def.bot) throw new Error(`${def.id} has no bot(state, rng). Add one to the GameDefinition to run sweeps.`);
  if (!Number.isInteger(opts.maxFrames) || opts.maxFrames < 1) throw new Error(`maxFrames must be a positive integer (got ${opts.maxFrames})`);
  const start = opts.startSeed ?? 1;
  const seeds = Array.isArray(opts.seeds) ? opts.seeds : Array.from({ length: opts.seeds }, (_, i) => start + i);
  if (seeds.length === 0) throw new Error("sweep needs at least one seed");
  const game = createHeadless(def, { data: opts.data, seed: seeds[0], level: opts.level, maxEvents: 1000 });
  const runs: SweepRun[] = [];
  for (const seed of seeds) {
    game.reset({ seed, level: opts.level });
    const botRng = createRng((seed ^ BOT_SALT) >>> 0);
    let done = game.isDone();
    while (!done && game.frame < opts.maxFrames) {
      const input = def.bot(game.state, botRng);
      game.step(1, input);
      done = game.isDone();
    }
    const m = def.metrics ? def.metrics(game.state) : {};
    const metrics: Record<string, number> = {};
    for (const [k, v] of Object.entries(m)) {
      if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${def.id}.metrics() returned non-finite "${k}" = ${v} for seed ${seed}; metrics must be finite numbers`);
      metrics[k] = v;
    }
    metrics.frames = game.frame;
    runs.push({ seed, frames: game.frame, done, metrics });
  }
  return {
    format: "sweep/v1",
    game: def.id,
    level: opts.level ?? null,
    seeds: seeds.length,
    maxFrames: opts.maxFrames,
    doneRate: runs.filter((r) => r.done).length / runs.length,
    metrics: aggregate(runs.map((r) => r.metrics)),
    runs,
  };
}

/** Nearest-rank percentile on a sorted array. */
export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx]!;
}

export function aggregate(rows: Array<Record<string, number>>): Record<string, MetricStats> {
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))].sort();
  const out: Record<string, MetricStats> = {};
  for (const k of keys) {
    const vals = rows.map((r) => r[k]).filter((v): v is number => typeof v === "number").sort((a, b) => a - b);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    out[k] = { mean: round(mean), p10: percentile(vals, 10), p50: percentile(vals, 50), p90: percentile(vals, 90), min: vals[0]!, max: vals[vals.length - 1]! };
  }
  return out;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** Flag metrics whose mean or median moved more than `threshold` (default 15%) vs the baseline. */
export function compareSweep(current: Pick<SweepReport, "metrics">, baseline: Pick<SweepReport, "metrics">, threshold = 0.15): SweepShift[] {
  const shifts: SweepShift[] = [];
  for (const [metric, cur] of Object.entries(current.metrics)) {
    const base = baseline.metrics?.[metric];
    if (!base) continue;
    for (const stat of ["mean", "p50"] as const) {
      const b = base[stat];
      const c = cur[stat];
      if (typeof b !== "number" || typeof c !== "number") continue;
      const denom = Math.max(Math.abs(b), 1e-9);
      const change = (c - b) / denom;
      if (Math.abs(change) > threshold && Math.abs(c - b) > 1e-9) shifts.push({ metric, stat, baseline: b, current: c, change: round(change) });
    }
  }
  return shifts;
}

export function formatSweep(r: SweepReport, shifts: SweepShift[] = []): string {
  const lines = [`sweep ${r.game}${r.level ? ` level ${r.level}` : ""}: ${r.seeds} seeds, maxFrames ${r.maxFrames}, done ${(r.doneRate * 100).toFixed(0)}%`];
  const w = Math.max(6, ...Object.keys(r.metrics).map((k) => k.length));
  lines.push(`  ${"metric".padEnd(w)}  ${["mean", "p10", "p50", "p90"].map((s) => s.padStart(10)).join("")}`);
  for (const [k, s] of Object.entries(r.metrics)) {
    lines.push(`  ${k.padEnd(w)}  ${[s.mean, s.p10, s.p50, s.p90].map((v) => String(Number(v.toFixed(3))).padStart(10)).join("")}`);
  }
  for (const s of shifts) {
    lines.push(`  SHIFT ${s.metric} ${s.stat}: ${s.baseline} → ${s.current} (${s.change > 0 ? "+" : ""}${(s.change * 100).toFixed(1)}%) vs reports/sweep-baseline.json`);
  }
  return lines.join("\n");
}
