import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { InputFrame } from "../../core/types.ts";
import { stateHash } from "../../core/trace.ts";
import type { InputSource } from "../../adapters/ts-core/index.ts";
import { fail, intFlag, jsonFlag, loadGame, parseArgs, UsageError } from "../../adapters/ts-core/node.ts";

/** Turn --input JSON into an input source: an object is held; an array [{f, input}] is a timeline. */
export function inputFromJson(v: unknown): InputSource | undefined {
  if (v === undefined) return undefined;
  if (Array.isArray(v)) {
    const tl = [...v].sort((x, y) => x.f - y.f) as Array<{ f: number; input: InputFrame }>;
    if (tl.some((e) => typeof e?.f !== "number" || typeof e?.input !== "object")) throw new UsageError('--input timeline must be [{"f":0,"input":{"right":true}}, …]');
    return (frame: number) => {
      let cur: InputFrame = {};
      for (const e of tl) if (e.f <= frame) cur = e.input;
      return cur;
    };
  }
  if (typeof v !== "object" || v === null) throw new UsageError('--input must be a JSON object like {"right":true} or a timeline array');
  return v as InputFrame;
}

/**
 * game step N [--seed S] [--level L] [--input JSON] [--record traces/x.json] [--json]
 * Fresh reset, step N frames, print { frame, events, state }. --record saves a trace/v1 with expect.hash.
 */
export async function run(args: string[], ctx: { cwd: string }): Promise<number> {
  try {
    const a = parseArgs(args, { booleans: ["json"], strings: ["seed", "level", "input", "record"] });
    const n = a._[0] === undefined ? 1 : Number(a._[0]);
    if (!Number.isInteger(n) || n < 0) throw new UsageError(`frames must be an integer >= 0 (got ${a._[0]}). Usage: game step 600 --seed 7`);
    const g = await loadGame(ctx.cwd);
    const game = g.create();
    game.reset({ seed: intFlag(a.flags, "seed", 1), level: a.flags.level as string | undefined });
    const r = game.step(n, inputFromJson(jsonFlag(a.flags, "input")));
    const state = game.getState();
    if (a.flags.record) {
      const file = resolve(ctx.cwd, String(a.flags.record));
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(game.trace({ frame: game.frame, hash: stateHash(state) }), null, 2) + "\n");
      console.error(`recorded trace → ${file}`);
    }
    console.log(JSON.stringify({ frame: r.frame, events: r.events, state }, null, a.flags.json ? 0 : 2));
    return 0;
  } catch (e) {
    return fail("step", e);
  }
}
