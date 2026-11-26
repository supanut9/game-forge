import { resolve } from "node:path";
import { list, parseArgs, str, type Parsed } from "../../review/args.ts";
import { checkManifest, manifestPath, type AssetSource, type Disclosure } from "../../assets/manifest.ts";
import { type AssetMeta, importCandidate, recordAsset } from "../../assets/import.ts";

const META = "[--source ai|hand|library] [--tool X] [--model M] [--plan P] [--prompt \"…\"] [--seed N] [--refs a,b] [--licence \"…\"] [--approved desk:<id>] [--disclosure pre-generated|live|none] [--spec design/…/card.yaml]";
const USAGE = `forge asset add <file> ${META} [--root .]
    record (or update) the manifest entry for a file already under assets/, with its sha256
forge asset import <candidate> --to processed/<path> ${META} [--root .]
    copy a candidate from .forge-cache/ into assets/<to> and record it
forge asset check [--root .]
    every file under assets/processed has an entry with licence + approved; sha256 matches; entries point to files`;

const SPEC = {
  root: "string", to: "string", source: "string", tool: "string", model: "string", plan: "string", prompt: "string",
  seed: "string", refs: "list", licence: "string", license: "string", approved: "string", disclosure: "string", spec: "string", help: "boolean",
} as const;

function meta(p: Parsed): AssetMeta {
  const seedRaw = str(p, "seed");
  const seed = seedRaw === undefined ? undefined : /^-?\d+$/.test(seedRaw) ? Number(seedRaw) : seedRaw;
  return {
    source: str(p, "source") as AssetSource | undefined,
    tool: str(p, "tool"),
    model: str(p, "model"),
    plan: str(p, "plan"),
    prompt: str(p, "prompt"),
    seed,
    refs: list(p, "refs"),
    licence: str(p, "licence") ?? str(p, "license"),
    approved: str(p, "approved"),
    disclosure: str(p, "disclosure") as Disclosure | undefined,
    spec: str(p, "spec"),
  };
}

export async function run(args: string[], ctx: { cwd: string }): Promise<number> {
  const [sub, ...rest] = args;
  if (!sub || sub === "help" || sub === "--help") {
    console.log(USAGE);
    return sub ? 0 : 1;
  }
  let p: Parsed;
  try {
    p = parseArgs(rest, { ...SPEC });
  } catch (e) {
    console.error(`forge asset: ${(e as Error).message}`);
    return 1;
  }
  const root = resolve(ctx.cwd, str(p, "root") ?? ".");
  try {
    if (sub === "add") {
      const file = p.positional[0];
      if (!file) return usage();
      const r = recordAsset(root, resolve(ctx.cwd, file), meta(p));
      if (r.errors.length) return fail("asset add", r.errors);
      console.log(`${r.created ? "added" : "updated"} ${r.entry.file} (${r.entry.source}, sha256 ${r.entry.sha256.slice(0, 12)}…) in ${manifestPath(root)}`);
      warnUnapproved(r.entry.licence, r.entry.approved);
      return 0;
    }
    if (sub === "import") {
      const cand = p.positional[0];
      const to = str(p, "to");
      if (!cand || !to) return usage();
      const r = importCandidate(root, ctx.cwd, cand, to, meta(p));
      if (r.errors.length) return fail("asset import", r.errors);
      console.log(`imported ${r.from} → assets/${r.entry.file} (sha256 ${r.entry.sha256.slice(0, 12)}…)`);
      warnUnapproved(r.entry.licence, r.entry.approved);
      return 0;
    }
    if (sub === "check") {
      const r = checkManifest(root);
      if (!r.ok) return fail(`asset check (${r.files} processed files, ${r.entries} entries)`, r.errors);
      console.log(`asset check: ok · ${r.files} processed files · ${r.entries} entries`);
      return 0;
    }
  } catch (e) {
    console.error(`forge asset ${sub}: ${(e as Error).message}`);
    return 1;
  }
  console.error(`forge asset: unknown subcommand "${sub}"\n\n${USAGE}`);
  return 1;
}

function usage(): number {
  console.error(USAGE);
  return 1;
}
function fail(what: string, errors: string[]): number {
  console.error(`forge ${what}: ${errors.length} problem(s)`);
  for (const e of errors) console.error(`  - ${e}`);
  return 1;
}
function warnUnapproved(licence?: string, approved?: string) {
  const miss = [!licence && "licence", !approved && "approved"].filter(Boolean);
  if (miss.length) console.log(`  note: no ${miss.join(" or ")} yet — "forge asset check" fails until set`);
}
