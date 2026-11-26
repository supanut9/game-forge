import { relative } from "node:path";
import { newGame, parseNewGameArgs } from "../../newgame/new-game.ts";

export async function run(args: string[], ctx: { cwd: string }): Promise<number> {
  let opts;
  try {
    opts = parseNewGameArgs(args, ctx.cwd);
  } catch (e) {
    console.error(`forge new-game: ${(e as Error).message}`);
    return 1;
  }
  try {
    const { dir, notes } = await newGame(opts);
    const rel = relative(opts.hub, dir);
    console.log(`Created ${rel} (${opts.engine}).`);
    for (const n of notes) console.log(`note: ${n}`);
    console.log(`\nNext:\n  cd ${opts.connect ? `repos/${opts.slug}` : rel} && bun install\n  bun x game verify --quick\n  Then use the new-game skill to publish this game's review desk and open D1 (design-interview).`);
    return 0;
  } catch (e) {
    console.error(`forge new-game: ${(e as Error).message}`);
    return 1;
  }
}
