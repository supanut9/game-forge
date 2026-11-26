import { formatReport, specCheck, SpecCheckError } from "../../checks/spec-check.ts";

const USAGE = `forge spec-check [paths...] [--all] [--changed] [--json] [--root <dir>] [--schemas <dir>] [--quiet]

Validate design files against forge/schemas. The format comes from each file's
"format: <name>/v<N>" key (markdown: front matter).

  paths        files or folders to check (a .txt tile map is checked via its map yaml)
  --all        every file with a format key under --root
  --changed    files changed vs git HEAD under --root; from the hub, also every
               game repo (games/<g>, repos/<g>) and task worktree
  --root DIR   base folder for --all/--changed (default: current folder)
  --schemas D  schema folder (default: nearest forge/schemas, then the kit's copy)
  --json       machine-readable report on stdout
  --quiet      only print problems and the summary
  --no-git     skip the decisions rule (approved spec changed without decisions.md)

With no paths and no --changed, checks --all. Exit 1 when any file fails.`;

export async function run(args: string[], ctx: { cwd: string }): Promise<number> {
  const paths: string[] = [];
  let all = false;
  let changed = false;
  let json = false;
  let quiet = false;
  let git = true;
  let root: string | undefined;
  let schemasDir: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    const value = () => {
      const v = args[++i];
      if (v === undefined || v.startsWith("--")) throw new SpecCheckError(`${a} needs a value`);
      return v;
    };
    try {
      if (a === "-h" || a === "--help") {
        console.log(USAGE);
        return 0;
      } else if (a === "--all") all = true;
      else if (a === "--changed") changed = true;
      else if (a === "--json") json = true;
      else if (a === "--quiet" || a === "-q") quiet = true;
      else if (a === "--no-git") git = false;
      else if (a === "--root") root = value();
      else if (a.startsWith("--root=")) root = a.slice(7);
      else if (a === "--schemas") schemasDir = value();
      else if (a.startsWith("--schemas=")) schemasDir = a.slice(10);
      else if (a.startsWith("-")) throw new SpecCheckError(`unknown option ${a}`);
      else paths.push(a);
    } catch (e) {
      console.error(`forge spec-check: ${(e as Error).message}\n\n${USAGE}`);
      return 2;
    }
  }
  if (paths.length === 0 && !changed) all = true;

  try {
    const report = await specCheck({ cwd: ctx.cwd, paths, all, changed, root, schemasDir, git });
    if (json) console.log(JSON.stringify(report, null, 2));
    else console.log(formatReport(report, { quiet }));
    return report.ok ? 0 : 1;
  } catch (e) {
    console.error(`forge spec-check: ${(e as Error).message}`);
    return 2;
  }
}
