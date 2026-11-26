// Game Control Protocol: types, JSON schemas and a transport-agnostic request handler. Browser-safe.
export * from "./types.ts";
export * from "./schema.ts";
export * from "./errors.ts";

import { ProtocolError } from "./errors.ts";
import { PROTOCOL_METHODS, type GameControl, type ProtocolRequest, type ProtocolResponse } from "./types.ts";

/** Dispatch one protocol request to a GameControl target and wrap the outcome as a ProtocolResponse. */
export async function handleRequest(target: GameControl, req: ProtocolRequest): Promise<ProtocolResponse> {
  const id = req && typeof req === "object" ? req.id : undefined;
  const fail = (code: ProtocolError["code"], message: string): ProtocolResponse => ({ ...(id !== undefined ? { id } : {}), ok: false, error: { code, message } });
  if (!req || typeof req !== "object" || typeof req.method !== "string") return fail("bad_request", 'request must be { "method": "<name>", "params": {...} }');
  if (!(PROTOCOL_METHODS as readonly string[]).includes(req.method))
    return fail("unknown_method", `unknown method "${req.method}". Known: ${PROTOCOL_METHODS.join(", ")}`);
  const p = (req.params ?? {}) as any;
  if (typeof p !== "object" || Array.isArray(p)) return fail("bad_request", `params for "${req.method}" must be an object`);
  try {
    let result: unknown;
    switch (req.method) {
      case "hello":
        result = await target.hello();
        break;
      case "reset":
        if (typeof p.seed !== "number") return fail("bad_request", 'reset needs params { "seed": <number>, "level"?: "<name>" }');
        result = await target.reset({ seed: p.seed, level: p.level });
        break;
      case "step":
        if (!Number.isInteger(p.frames) || p.frames < 0) return fail("bad_request", 'step needs params { "frames": <int >= 0>, "input"?: {...} }');
        result = await target.step(p.frames, p.input);
        break;
      case "getState":
        result = await target.getState();
        break;
      case "query":
        result = await target.query(p);
        break;
      case "call":
        if (typeof p.cmd !== "string") return fail("bad_request", 'call needs params { "cmd": "<command>", "args"?: ... }');
        result = await target.call(p.cmd, p.args);
        break;
      case "snapshot": {
        const sid = await target.snapshot(p.id);
        const st = (await target.metrics()) as { frame: number };
        result = { id: sid, frame: st.frame };
        break;
      }
      case "restore":
        if (typeof p.id !== "string") return fail("bad_request", 'restore needs params { "id": "<snapshot id>" }');
        await target.restore(p.id);
        result = { frame: ((await target.metrics()) as { frame: number }).frame };
        break;
      case "replay":
        if (!p.trace) return fail("bad_request", 'replay needs params { "trace": <trace/v1>, "until"?: <frame> }');
        result = await target.replay(p.trace, { until: p.until });
        break;
      case "events": {
        const evs = await target.events(p.sinceFrame);
        result = typeof p.type === "string" ? evs.filter((e) => e.type === p.type) : evs;
        break;
      }
      case "metrics":
        result = await target.metrics();
        break;
      case "ui":
        result = await target.ui();
        break;
      case "screenshot":
        if (!target.screenshot) return fail("unsupported", "screenshot needs the browser bridge (exposeBridge with a canvas); the headless adapter has no pixels");
        result = { dataUrl: await target.screenshot() };
        break;
      case "raw":
        if (!target.raw) return fail("unsupported", "this adapter does not support raw ops");
        if (typeof p.op !== "string") return fail("bad_request", 'raw needs params { "op": "<name>", "args"?: ... }');
        result = await target.raw(p.op, p.args);
        break;
    }
    return { ...(id !== undefined ? { id } : {}), ok: true, result } as ProtocolResponse;
  } catch (e) {
    if (e instanceof ProtocolError) return fail(e.code, e.message);
    return fail("game_error", e instanceof Error ? e.message : String(e));
  }
}
