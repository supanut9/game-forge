import { fail, loadGame, parseArgs } from "../../adapters/ts-core/node.ts";

/** game hello — engine, game id, capabilities and config summary as JSON. */
export async function run(args: string[], ctx: { cwd: string }): Promise<number> {
  try {
    const a = parseArgs(args, { booleans: ["json"] });
    const g = await loadGame(ctx.cwd);
    const out = { ...g.create().hello(), name: g.config.name, root: g.root, adapter: g.config.adapter, entry: g.config.entry };
    console.log(JSON.stringify(out, null, a.flags.json ? 0 : 2));
    return 0;
  } catch (e) {
    return fail("hello", e);
  }
}
