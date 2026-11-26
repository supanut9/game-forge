import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { stateHash, type TraceV1 } from "../../core/trace.ts";
import { fail, intFlag, loadGame, parseArgs, UsageError } from "../../adapters/ts-core/node.ts";
import { checkAssertions, checkOp } from "../../checks/scenario.ts";

/** Check a trace's expect block against a replay outcome; returns failure messages. */
export function checkTraceExpect(t: TraceV1, r: { frame: number; events: Array<{ type: string }>; state: unknown }): string[] {
  const e = t.expect;
  if (!e) return [];
  const out: string[] = [];
  if (e.frame !== undefined && e.frame !== r.frame) out.push(`expect.frame ${e.frame} but replay ended at frame ${r.frame}`);
  if (e.hash !== undefined) {
    const h = stateHash(r.state);
    if (h !== e.hash) out.push(`expect.hash ${e.hash} but replayed state hashes to ${h} (the game is no longer deterministic for this trace, or its logic changed)`);
  }
  if (e.state) for (const m of checkAssertions(r.state, e.state)) out.push(`expect.state ${m}`);
  for (const ev of e.events ?? []) {
    const n = r.events.filter((x) => x.type === ev.type).length;
    const spec = ev.count === undefined ? { gte: 1 } : typeof ev.count === "number" ? { eq: ev.count } : ev.count;
    const m = checkOp(true, n, spec);
    if (m) out.push(`expect.events ${ev.type} count ${m}`);
  }
  return out;
}

/** game replay <trace.json> [--until N] [--json] — replay; exit 1 when the trace's expect block fails. */
export async function run(args: string[], ctx: { cwd: string }): Promise<number> {
  try {
    const a = parseArgs(args, { booleans: ["json", "state"], strings: ["until"] });
    if (!a._[0]) throw new UsageError("usage: game replay traces/<name>.json [--until N] [--json]");
    const file = resolve(ctx.cwd, a._[0]);
    let trace: TraceV1;
    try {
      trace = JSON.parse(readFileSync(file, "utf8"));
    } catch (e) {
      throw new Error(`cannot read trace ${file}: ${(e as Error).message}`);
    }
    const g = await loadGame(ctx.cwd);
    const game = g.create();
    const until = a.flags.until !== undefined ? intFlag(a.flags, "until", 0) : undefined;
    const r = game.replay(trace, { until });
    const partial = until !== undefined && until < (trace.end ?? Infinity);
    const failures = partial ? [] : checkTraceExpect(trace, r);
    if (a.flags.json) {
      console.log(JSON.stringify({ frame: r.frame, events: r.events, state: r.state, hash: stateHash(r.state), expect: trace.expect ? (partial ? "skipped (--until)" : failures.length ? "fail" : "pass") : "none", failures }, null, 2));
    } else {
      console.log(`replayed ${file} to frame ${r.frame}: ${r.events.length} events, state hash ${stateHash(r.state)}`);
      if (a.flags.state) console.log(JSON.stringify(r.state, null, 2));
      if (!trace.expect) console.log("no expect block (record one with: game step N --record traces/x.json)");
      else if (partial) console.log("expect block skipped because --until stops before the end of the trace");
      else if (failures.length) console.log(`FAIL\n  ${failures.join("\n  ")}`);
      else console.log("PASS expect block matches");
    }
    return failures.length ? 1 : 0;
  } catch (e) {
    return fail("replay", e);
  }
}
