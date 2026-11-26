import { fail, intFlag, loadGame, parseArgs } from "../../adapters/ts-core/node.ts";

/** game reset [--seed N] [--level L] [--json] — print the initial state. */
export async function run(args: string[], ctx: { cwd: string }): Promise<number> {
  try {
    const a = parseArgs(args, { booleans: ["json"], strings: ["seed", "level"] });
    const g = await loadGame(ctx.cwd);
    const game = g.create();
    const level = a.flags.level as string | undefined;
    game.reset({ seed: intFlag(a.flags, "seed", 1), level });
    console.log(JSON.stringify({ frame: game.frame, seed: game.seed, level: level ?? null, state: game.getState() }, null, a.flags.json ? 0 : 2));
    return 0;
  } catch (e) {
    return fail("reset", e);
  }
}
