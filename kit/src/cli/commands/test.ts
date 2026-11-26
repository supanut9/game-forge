import { existsSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fail, loadGame, parseArgs, runShell, type LoadedGame } from "../../adapters/ts-core/node.ts";
import { listScenarioFiles, loadScenarioFile, runScenario, type ScenarioResult } from "../../checks/scenario.ts";

export interface SuiteResult {
  passed: boolean;
  results: ScenarioResult[];
}

/** Run scenario files (default: scenarios/*.yaml) against fresh headless instances. Format errors count as failures. */
export async function runScenarioFiles(g: LoadedGame, files?: string[]): Promise<SuiteResult> {
  const list = files?.length ? files.map((f) => resolve(f)) : await listScenarioFiles(g.root);
  const results: ScenarioResult[] = [];
  for (const file of list) {
    const rel = relative(g.root, file);
    if (!existsSync(file)) {
      results.push({ name: rel, file: rel, passed: false, seed: 0, frame: 0, steps: [], failures: [`file not found: ${file}`], durationMs: 0 });
      continue;
    }
    try {
      const scn = await loadScenarioFile(file);
      results.push(runScenario(scn, g.create(), rel));
    } catch (e) {
      results.push({ name: rel, file: rel, passed: false, seed: 0, frame: 0, steps: [], failures: [(e as Error).message], durationMs: 0 });
    }
  }
  return { passed: results.every((r) => r.passed), results };
}

export interface UnitResult {
  status: "pass" | "fail" | "skipped";
  reason?: string;
  output?: string;
}

/** `bun test` in the game root when it has a test/ or tests/ folder. */
export function runUnit(root: string): UnitResult {
  const dir = ["test", "tests"].find((d) => existsSync(join(root, d)));
  if (!dir) return { status: "skipped", reason: "skipped: no test/ folder" };
  const r = runShell(`bun test ./${dir}`, root);
  const output = `${r.stdout}\n${r.stderr}`.trim();
  if (r.ok) return { status: "pass", output };
  return { status: "fail", reason: r.startError ? `bun test could not start: ${r.startError}` : `bun test exited ${r.status}`, output };
}

export function formatScenarioResults(s: SuiteResult): string {
  if (s.results.length === 0) return "no scenarios (add scenarios/*.yaml — start from forge/templates)";
  const lines = s.results.map((r) => (r.passed ? `PASS ${r.name}  [${r.file}] ${r.durationMs}ms` : `FAIL ${r.name}  [${r.file}]\n     ${r.failures.join("\n     ")}`));
  const nFail = s.results.filter((r) => !r.passed).length;
  lines.push(`${s.results.length - nFail}/${s.results.length} scenarios passed`);
  return lines.join("\n");
}

/** game test [--fast] [--json] [files...] — scenarios; without --fast also the game's `bun test`. */
export async function run(args: string[], ctx: { cwd: string }): Promise<number> {
  try {
    const a = parseArgs(args, { booleans: ["fast", "json"] });
    const g = await loadGame(ctx.cwd);
    const suite = await runScenarioFiles(g, a._.map((f) => resolve(ctx.cwd, f)));
    const unit = a.flags.fast ? undefined : runUnit(g.root);
    const ok = suite.passed && unit?.status !== "fail";
    if (a.flags.json) {
      console.log(JSON.stringify({ passed: ok, scenarios: suite.results, unit: unit ? { status: unit.status, reason: unit.reason } : undefined }, null, 2));
    } else {
      if (unit) {
        console.log(`unit: ${unit.status}${unit.reason ? ` (${unit.reason})` : ""}`);
        if (unit.status === "fail" && unit.output) console.log(unit.output.split("\n").slice(-30).join("\n"));
      }
      console.log(formatScenarioResults(suite));
    }
    return ok ? 0 : 1;
  } catch (e) {
    return fail("test", e);
  }
}
