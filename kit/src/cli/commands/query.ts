import type { Selector } from "../../core/types.ts";
import { fail, intFlag, jsonFlag, loadGame, parseArgs, UsageError } from "../../adapters/ts-core/node.ts";
import { inputFromJson } from "./step.ts";

/** game query '<selector JSON>' [--frames N] [--seed S] [--level L] [--input JSON] [--json] */
export async function run(args: string[], ctx: { cwd: string }): Promise<number> {
  try {
    const a = parseArgs(args, { booleans: ["json"], strings: ["seed", "level", "input", "frames", "selector"] });
    const raw = (a.flags.selector as string | undefined) ?? a._[0] ?? "{}";
    let sel: Selector;
    try {
      sel = JSON.parse(raw);
    } catch {
      throw new UsageError(`selector must be JSON like '{"type":"coin"}' or '{"within":{"x":0,"y":0,"r":50}}' (got ${raw})`);
    }
    const g = await loadGame(ctx.cwd);
    const game = g.create();
    game.reset({ seed: intFlag(a.flags, "seed", 1), level: a.flags.level as string | undefined });
    const frames = intFlag(a.flags, "frames", 0);
    if (frames > 0) game.step(frames, inputFromJson(jsonFlag(a.flags, "input")));
    console.log(JSON.stringify({ frame: game.frame, selector: sel, entities: game.query(sel) }, null, a.flags.json ? 0 : 2));
    return 0;
  } catch (e) {
    return fail("query", e);
  }
}
