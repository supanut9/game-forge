import { existsSync } from "node:fs";
import { join } from "node:path";

export type CommandModule = { run(args: string[], ctx: { cwd: string }): Promise<number> };

export async function dispatch(tool: "forge" | "game", commands: Record<string, string>, argv: string[]): Promise<number> {
  const [name, ...args] = argv;
  if (!name || name === "help" || name === "--help" || name === "-h") {
    printHelp(tool, commands);
    return name ? 0 : 1;
  }
  if (name === "--version" || name === "-v") {
    const pkg = await import("../../package.json", { with: { type: "json" } });
    console.log(pkg.default.version);
    return 0;
  }
  if (!(name in commands)) {
    console.error(`${tool}: unknown command "${name}". Run "${tool} help" for the list.`);
    return 1;
  }
  const file = join(import.meta.dir, "commands", `${name}.ts`);
  if (!existsSync(file)) {
    console.error(`${tool} ${name}: not available in this kit build (missing ${file}).`);
    return 1;
  }
  const mod = (await import(file)) as CommandModule;
  return mod.run(args, { cwd: process.cwd() });
}

function printHelp(tool: string, commands: Record<string, string>) {
  console.log(`${tool} — Game Forge kit\n\nUsage: ${tool} <command> [options]\n`);
  const width = Math.max(...Object.keys(commands).map((k) => k.length));
  for (const [k, v] of Object.entries(commands)) console.log(`  ${k.padEnd(width)}  ${v}`);
}
