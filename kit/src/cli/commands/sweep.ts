import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SWEEP_DEFAULTS } from "../../core/config.ts";
import { fail, intFlag, loadGame, parseArgs, reportsDir, type LoadedGame } from "../../adapters/ts-core/node.ts";
import { compareSweep, formatSweep, runSweep, type SweepReport, type SweepShift } from "../../checks/sweep.ts";

export interface GameSweep {
  report: SweepReport;
  shifts: SweepShift[];
  baseline: string | null;
}

/** Run the sweep with config defaults, write reports/sweep.json and compare to reports/sweep-baseline.json. */
export function sweepGame(g: LoadedGame, o: { seeds?: number; maxFrames?: number; level?: string; threshold?: number } = {}): GameSweep {
  const cfg = g.config.sweep ?? SWEEP_DEFAULTS;
  const report = runSweep(g.def, { seeds: o.seeds ?? cfg.seeds, maxFrames: o.maxFrames ?? cfg.maxFrames, level: o.level, data: g.data });
  const dir = reportsDir(g.root);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "sweep.json"), JSON.stringify(report, null, 2) + "\n");
  const basePath = join(dir, "sweep-baseline.json");
  if (!existsSync(basePath)) return { report, shifts: [], baseline: null };
  let base: SweepReport;
  try {
    base = JSON.parse(readFileSync(basePath, "utf8"));
  } catch (e) {
    throw new Error(`${basePath} is not valid JSON (${(e as Error).message}). Fix: re-create it with game sweep --update-baseline`);
  }
  return { report, shifts: compareSweep(report, base, o.threshold ?? 0.15), baseline: basePath };
}

/**
 * game sweep [--seeds N] [--max-frames N] [--level L] [--update-baseline] [--strict] [--json]
 * Shifts >15% vs reports/sweep-baseline.json are printed; --strict makes them exit 1.
 */
export async function run(args: string[], ctx: { cwd: string }): Promise<number> {
  try {
    const a = parseArgs(args, { booleans: ["json", "update-baseline", "strict"], strings: ["seeds", "max-frames", "level", "threshold"] });
    const g = await loadGame(ctx.cwd);
    const threshold = a.flags.threshold !== undefined ? Number(a.flags.threshold) : undefined;
    const r = sweepGame(g, {
      seeds: a.flags.seeds !== undefined ? intFlag(a.flags, "seeds", 0) : undefined,
      maxFrames: a.flags["max-frames"] !== undefined ? intFlag(a.flags, "max-frames", 0) : undefined,
      level: a.flags.level as string | undefined,
      threshold,
    });
    if (a.flags["update-baseline"]) {
      writeFileSync(join(reportsDir(g.root), "sweep-baseline.json"), JSON.stringify(r.report, null, 2) + "\n");
    }
    if (a.flags.json) {
      const { runs: _runs, ...summary } = r.report;
      console.log(JSON.stringify({ ...summary, shifts: r.shifts, baseline: r.baseline }, null, 2));
    } else {
      console.log(formatSweep(r.report, r.shifts));
      if (!r.baseline && !a.flags["update-baseline"]) console.log("  (no reports/sweep-baseline.json — run game sweep --update-baseline once the balance is approved)");
      if (a.flags["update-baseline"]) console.log("  baseline updated → reports/sweep-baseline.json");
      console.log("  full results → reports/sweep.json");
    }
    return a.flags.strict && r.shifts.length ? 1 : 0;
  } catch (e) {
    return fail("sweep", e);
  }
}
