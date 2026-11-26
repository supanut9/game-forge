import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fail, loadGame, parseArgs, reportsDir, type LoadedGame } from "../../adapters/ts-core/node.ts";
import { runSmoke } from "../../checks/smoke.ts";
import { runVisual } from "../../checks/visual.ts";
import { formatScenarioResults, runScenarioFiles, runUnit } from "./test.ts";
import { sweepGame } from "./sweep.ts";

export type RungStatus = "pass" | "fail" | "warn" | "skipped" | "not run";

export interface Rung {
  name: "unit" | "scenarios" | "sweep" | "smoke" | "visual";
  status: RungStatus;
  summary: string;
  details?: string[];
  durationMs: number;
}

export interface VerifyReport {
  format: "verify/v1";
  game: string;
  quick: boolean;
  passed: boolean;
  rungs: Rung[];
  at: string;
}

const RUNGS: Rung["name"][] = ["unit", "scenarios", "sweep", "smoke", "visual"];

/** Run the check ladder. Stops at the first failing rung unless `all`. */
export async function verifyGame(g: LoadedGame, o: { quick?: boolean; all?: boolean } = {}): Promise<VerifyReport> {
  const rungs: Rung[] = [];
  let stopped = false;
  for (const name of RUNGS) {
    if (stopped) {
      rungs.push({ name, status: "not run", summary: "an earlier rung failed (use --all to run every rung)", durationMs: 0 });
      continue;
    }
    const t0 = performance.now();
    const rung = await runRung(name, g, o);
    rung.durationMs = Math.round(performance.now() - t0);
    rungs.push(rung);
    if (rung.status === "fail" && !o.all) stopped = true;
  }
  return { format: "verify/v1", game: g.config.name, quick: !!o.quick, passed: rungs.every((r) => r.status !== "fail"), rungs, at: new Date().toISOString() };
}

async function runRung(name: Rung["name"], g: LoadedGame, o: { quick?: boolean }): Promise<Rung> {
  const base = { name, durationMs: 0 };
  try {
    switch (name) {
      case "unit": {
        const u = runUnit(g.root);
        return { ...base, status: u.status, summary: u.reason ?? "bun test passed", ...(u.status === "fail" && u.output ? { details: u.output.split("\n").slice(-40) } : {}) };
      }
      case "scenarios": {
        const s = await runScenarioFiles(g);
        if (s.results.length === 0) return { ...base, status: "skipped", summary: "skipped: no scenarios/*.yaml" };
        const nFail = s.results.filter((r) => !r.passed).length;
        const first = s.results.find((r) => !r.passed);
        return {
          ...base,
          status: nFail ? "fail" : "pass",
          summary: nFail ? `${s.results.length - nFail}/${s.results.length} passed; ${first!.file}: ${first!.failures[0]}` : `${s.results.length}/${s.results.length} passed`,
          details: formatScenarioResults(s).split("\n"),
        };
      }
      case "sweep": {
        if (!g.def.bot) return { ...base, status: "skipped", summary: "skipped: GameDefinition has no bot()" };
        const r = sweepGame(g);
        const head = `${r.report.seeds} seeds, done ${(r.report.doneRate * 100).toFixed(0)}%`;
        if (r.shifts.length) {
          return {
            ...base,
            status: "warn",
            summary: `${head}; ${r.shifts.length} metric shift(s) >15% vs baseline: ${r.shifts.map((s) => `${s.metric}.${s.stat} ${(s.change * 100).toFixed(0)}%`).join(", ")}`,
            details: r.shifts.map((s) => `${s.metric} ${s.stat}: ${s.baseline} → ${s.current}`),
          };
        }
        return { ...base, status: "pass", summary: `${head}${r.baseline ? ", within 15% of baseline" : ", no baseline yet"}` };
      }
      case "smoke": {
        if (o.quick) return { ...base, status: "skipped", summary: "skipped: --quick" };
        const r = await runSmoke({ root: g.root, config: g.config });
        return { ...base, status: r.status, summary: r.reason ?? `no browser errors${r.screenshot ? `; screenshot ${relative(g.root, r.screenshot)}` : ""}`, ...(r.errors.length ? { details: r.errors } : {}) };
      }
      case "visual": {
        if (o.quick) return { ...base, status: "skipped", summary: "skipped: --quick" };
        const r = await runVisual({ root: g.root, config: g.config });
        return {
          ...base,
          status: r.status,
          summary: r.reason ?? `${r.items.length} baseline(s) match`,
          ...(r.items.length ? { details: r.items.map((i) => `${i.status} ${i.name}${i.diffRatio !== undefined ? ` ${(i.diffRatio * 100).toFixed(2)}%` : ""}${i.message ? ` — ${i.message}` : ""}`) } : {}),
        };
      }
    }
  } catch (e) {
    return { ...base, status: "fail", summary: `${name} crashed: ${(e as Error).message}` };
  }
}

export function summaryLines(r: VerifyReport): string[] {
  const lines = [`game verify${r.quick ? " --quick" : ""} — ${r.game} — ${r.passed ? "PASS" : "FAIL"}`];
  for (const rung of r.rungs) {
    const s = rung.summary.replace(/\s+/g, " ");
    lines.push(`  ${rung.name.padEnd(9)} ${rung.status.padEnd(7)} ${s.length > 140 ? `${s.slice(0, 137)}...` : s}`);
  }
  const firstFail = r.rungs.find((x) => x.status === "fail");
  if (firstFail) lines.push(`  fix first: ${firstFail.name} — see reports/verify-summary.md`);
  lines.push("  reports → reports/verify-summary.md, reports/verify.json");
  return lines.slice(0, 10);
}

function markdown(r: VerifyReport): string {
  const out = [`# verify — ${r.game}`, "", `${r.passed ? "**PASS**" : "**FAIL**"}${r.quick ? " (quick)" : ""} · ${r.at}`, "", "| rung | status | summary | ms |", "|---|---|---|---|"];
  for (const x of r.rungs) out.push(`| ${x.name} | ${x.status} | ${x.summary.replace(/\|/g, "\\|").replace(/\n/g, " ")} | ${x.durationMs} |`);
  for (const x of r.rungs) {
    if (!x.details?.length) continue;
    out.push("", `## ${x.name}`, "", "```", ...x.details, "```");
  }
  return out.join("\n") + "\n";
}

/** game verify [--quick] [--all] [--json] — unit → scenarios → sweep → smoke → visual. */
export async function run(args: string[], ctx: { cwd: string }): Promise<number> {
  try {
    const a = parseArgs(args, { booleans: ["quick", "all", "json"] });
    const g = await loadGame(ctx.cwd);
    const report = await verifyGame(g, { quick: !!a.flags.quick, all: !!a.flags.all });
    const dir = reportsDir(g.root);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "verify.json"), JSON.stringify(report, null, 2) + "\n");
    writeFileSync(join(dir, "verify-summary.md"), markdown(report));
    console.log(a.flags.json ? JSON.stringify(report, null, 2) : summaryLines(report).join("\n"));
    return report.passed ? 0 : 1;
  } catch (e) {
    return fail("verify", e);
  }
}
