import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { findHub, kitRoot, packDir } from "../pack/paths.ts";

export interface NewGameOptions {
  slug: string;
  name?: string;
  engine: string;
  hub: string;
  linkKit: boolean;
  git: boolean;
  connect: boolean;
  story: boolean;
}

const SKELETONS: Record<string, string> = { phaser: "phaser-ts" };

// Blank design files every new game starts with; the rest are copied by skills when needed.
const DESIGN_FILES: Array<[template: string, target: string]> = [
  ["00-pitch.md", "design/00-pitch.md"],
  ["01-loop.md", "design/01-loop.md"],
  ["02-feel.yaml", "design/02-feel.yaml"],
  ["style-bible.md", "design/style/style-bible.md"],
  ["generation.yaml", "design/style/generation.yaml"],
  ["palette.json", "design/style/palette.json"],
  ["ui-rules.md", "design/style/ui-rules.md"],
  ["audio-bible.md", "design/audio/audio-bible.md"],
  ["glossary.md", "design/glossary.md"],
  ["open-questions.md", "design/open-questions.md"],
  ["decisions.md", "design/decisions.md"],
];
const STORY_FILES: Array<[string, string]> = [["story-bible.md", "design/story/story-bible.md"]];

const TEXT_EXT = /\.(ts|js|json|md|yaml|yml|html|css|txt|gitignore|gitattributes)$|^\.git(ignore|attributes)$/;
const SKIP = new Set(["node_modules", "dist", "reports", ".forge-cache", "bun.lock", "bun.lockb"]);

export function validateSlug(slug: string): string | null {
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(slug)) return `"${slug}" is not a valid slug. Use 2-41 lowercase letters, digits or dashes, starting with a letter (e.g. ember-run).`;
  return null;
}

export function titleFromSlug(slug: string): string {
  return slug.split("-").map((w) => w[0]!.toUpperCase() + w.slice(1)).join(" ");
}

function copyTree(src: string, dst: string, replace: (text: string) => string) {
  mkdirSync(dst, { recursive: true });
  for (const entry of readdirSync(src)) {
    if (SKIP.has(entry)) continue;
    const from = join(src, entry);
    const to = join(dst, entry);
    if (statSync(from).isDirectory()) copyTree(from, to, replace);
    else if (TEXT_EXT.test(entry)) writeFileSync(to, replace(readFileSync(from, "utf8")));
    else cpSync(from, to);
  }
}

function run(cmd: string, args: string[], cwd: string): { ok: boolean; out: string } {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8" });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() };
}

function has(cmd: string): boolean {
  return spawnSync("sh", ["-c", `command -v ${cmd}`], { encoding: "utf8" }).status === 0;
}

export async function newGame(o: NewGameOptions): Promise<{ dir: string; notes: string[] }> {
  const notes: string[] = [];
  const slugError = validateSlug(o.slug);
  if (slugError) throw new Error(slugError);
  const skeletonName = SKELETONS[o.engine];
  if (!skeletonName) {
    const known = Object.keys(SKELETONS).join(", ");
    throw new Error(`No skeleton for engine "${o.engine}" yet (available: ${known}). The Godot adapter is planned but not built in this kit.`);
  }
  const pack = packDir(o.hub);
  const skeleton = join(pack, "forge", "game-skeletons", skeletonName);
  const templates = join(pack, "forge", "templates");
  if (!existsSync(skeleton)) throw new Error(`Skeleton not found at ${skeleton}. Run "forge pack sync" or reinstall the kit.`);

  const dir = join(o.hub, "games", o.slug);
  if (existsSync(dir)) throw new Error(`${relative(o.hub, dir)} already exists. Pick another slug or remove it first.`);
  if (existsSync(join(o.hub, "repos", o.slug))) throw new Error(`repos/${o.slug} already exists in the workspace. Pick another slug or run "awo remove ${o.slug}".`);

  const name = o.name ?? titleFromSlug(o.slug);
  const kitPkg = JSON.parse(readFileSync(join(kitRoot(), "package.json"), "utf8"));
  const replace = (t: string) => t.replaceAll("__GAME_SLUG__", o.slug).replaceAll("__GAME_NAME__", name);
  copyTree(skeleton, dir, replace);

  // Design starts as blank, draft templates.
  for (const [tpl, target] of [...DESIGN_FILES, ...(o.story ? STORY_FILES : [])]) {
    const from = join(templates, tpl);
    if (!existsSync(from)) { notes.push(`template ${tpl} missing; skipped ${target}`); continue; }
    const to = join(dir, target);
    mkdirSync(dirname(to), { recursive: true });
    if (!existsSync(to)) writeFileSync(to, replace(readFileSync(from, "utf8")));
  }

  // game.config.json: name, modules, kit range.
  const cfgPath = join(dir, "game.config.json");
  const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
  cfg.name = name;
  cfg.kit = `^${kitPkg.version}`;
  cfg.modules = { ...(cfg.modules ?? {}), story: o.story, voice: false };
  writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + "\n");

  // package.json: link the local kit when developing the template itself.
  const pkgPath = join(dir, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  pkg.name = o.slug;
  pkg.devDependencies ??= {};
  pkg.devDependencies["@supanut9/game-forge-kit"] = o.linkKit ? `file:${relative(dir, kitRoot())}` : `^${kitPkg.version}`;
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
  if (o.linkKit) notes.push("kit linked from the local workspace (file:). Switch to the npm version before pushing, or CI cannot install it.");

  if (o.git) {
    const init = run("git", ["init", "-q", "-b", "main"], dir);
    if (!init.ok) notes.push(`git init failed: ${init.out}`);
    if (has("git-lfs")) run("git", ["lfs", "install", "--local"], dir);
    else notes.push("git-lfs is not installed: assets will not go to LFS until you install it and run `git lfs install --local`.");
    run("git", ["add", "-A"], dir);
    const commit = run("git", ["commit", "-q", "-m", `chore(bootstrap): [${o.slug}] scaffold from Game Forge kit ${kitPkg.version}`], dir);
    if (!commit.ok) notes.push(`initial commit skipped: ${commit.out.split("\n")[0]}`);
  }

  if (o.connect) {
    if (!has("awo")) notes.push(`awo not found: link it yourself with "awo connect games/${o.slug}".`);
    else {
      // repos/ is gitignored, so a fresh clone of the template does not have it yet.
      mkdirSync(join(o.hub, "repos"), { recursive: true });
      const c = run("awo", ["connect", join("games", o.slug)], o.hub);
      if (!c.ok) notes.push(`awo connect failed: ${c.out}`);
      else {
        const t = run("awo", ["test-command", o.slug, "bun x game verify"], o.hub);
        if (!t.ok) notes.push(`awo test-command failed: ${t.out}`);
      }
    }
  }
  return { dir, notes };
}

export function parseNewGameArgs(args: string[], cwd: string): NewGameOptions {
  const o: Partial<NewGameOptions> & { engine: string } = { engine: "phaser", linkKit: false, git: true, connect: true, story: false };
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    const val = () => {
      const v = args[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === "--engine") o.engine = val();
    else if (a === "--name") o.name = val();
    else if (a === "--hub") o.hub = resolve(cwd, val());
    else if (a === "--link-kit") o.linkKit = true;
    else if (a === "--no-git") o.git = false;
    else if (a === "--no-connect") o.connect = false;
    else if (a === "--story") o.story = true;
    else if (a.startsWith("--")) throw new Error(`unknown option ${a}`);
    else rest.push(a);
  }
  if (rest.length !== 1) throw new Error("usage: forge new-game <slug> [--engine phaser] [--name \"Ember Run\"] [--story] [--link-kit] [--no-git] [--no-connect]");
  const hub = o.hub ?? findHub(cwd);
  if (!hub) throw new Error("Not inside a Game Forge workspace (no .workspace/manifest.json found above this folder). Run this from the workspace or pass --hub <dir>.");
  return { slug: rest[0]!, engine: o.engine, name: o.name, hub, linkKit: !!o.linkKit, git: !!o.git, connect: !!o.connect, story: !!o.story };
}
