import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { fail, intFlag, loadGame, parseArgs } from "../../adapters/ts-core/node.ts";
import { checkUi, type UiRules } from "../../checks/ui-check.ts";

/** Map design/style/ui-rules.md front matter (ui-rules/v1) onto checkUi options. */
export function rulesFromDesign(root: string): UiRules {
  const file = join(root, "design", "style", "ui-rules.md");
  if (!existsSync(file)) return {};
  const m = readFileSync(file, "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const fm = (parseYaml(m[1]!) ?? {}) as Record<string, unknown>;
  const num = (k: string) => (typeof fm[k] === "number" ? (fm[k] as number) : undefined);
  const expand = num("pseudo_loc_expand");
  return {
    minFontPx: num("min_text_px"),
    minContrast: num("min_contrast"),
    minTouchPx: num("min_touch_px"),
    pseudoLocFactor: expand === undefined ? undefined : 1 + expand,
  };
}

/** game ui-check — overflow, contrast, font size, pseudo-localization and link checks on the game's ui() nodes. */
export async function run(args: string[], ctx: { cwd: string }): Promise<number> {
  try {
    const a = parseArgs(args, { booleans: ["json"], strings: ["seed", "level", "frames"] });
    const g = await loadGame(ctx.cwd);
    const game = g.create({ seed: intFlag(a.flags, "seed", 1), level: a.flags.level as string | undefined });
    game.step(intFlag(a.flags, "frames", 1));
    const nodes = game.ui();
    const rules = rulesFromDesign(g.root);
    const report = checkUi(nodes, rules);
    const outDir = join(g.root, "reports");
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "ui-check.json"), JSON.stringify({ nodes: nodes.length, rules, ...report }, null, 2) + "\n");
    if (a.flags.json) console.log(JSON.stringify(report));
    else {
      if (!nodes.length) console.log("ui-check: the game's ui() returned no nodes — nothing to check.");
      for (const c of report.checks) console.log(`${c.status.toUpperCase().padEnd(8)} ${c.name}: ${c.detail}`);
      for (const i of report.issues) console.log(`  - [${i.rule}] ${i.node ?? i.screen ?? ""} ${i.detail}`);
      console.log(report.ok ? "ui-check passed" : `ui-check failed: ${report.issues.length} issue(s) (report: reports/ui-check.json)`);
    }
    return report.ok ? 0 : 1;
  } catch (e) {
    return fail("ui-check", e);
  }
}
