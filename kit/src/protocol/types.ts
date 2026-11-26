// Game Control Protocol (GCP) v1 — the one contract every adapter (ts-core headless, browser bridge,
// godot) speaks. Requests/responses are plain JSON so they work over stdio, HTTP, WebSocket or page.evaluate.
import type { Entity, GameEvent, InputFrame, Selector, UiNode } from "../core/types.ts";
import type { TraceV1 } from "../core/trace.ts";

export const PROTOCOL_VERSION = "gcp/v1";

export const PROTOCOL_METHODS = [
  "hello",
  "reset",
  "step",
  "getState",
  "query",
  "call",
  "snapshot",
  "restore",
  "replay",
  "events",
  "metrics",
  "ui",
  "screenshot",
  "raw",
] as const;
export type ProtocolMethod = (typeof PROTOCOL_METHODS)[number];

export interface HelloResult {
  engine: "ts-core" | "godot" | (string & {});
  game: string;
  version: string;
  protocol?: string;
  capabilities: string[];
  levels?: string[];
  fixedDt?: number;
}

export interface StepResult {
  frame: number;
  events: GameEvent[];
}

export interface ReplayResult extends StepResult {
  state: unknown;
}

export interface Metrics {
  frame: number;
  entities: number;
  avgStepMs: number;
  [k: string]: number;
}

/** Params and result per method. */
export interface ProtocolMap {
  hello: { params: Record<string, never> | undefined; result: HelloResult };
  reset: { params: { seed: number; level?: string }; result: { frame: number; state: unknown } };
  step: { params: { frames: number; input?: InputFrame }; result: StepResult };
  getState: { params: { path?: string } | undefined; result: unknown };
  query: { params: Selector | undefined; result: Entity[] };
  call: { params: { cmd: string; args?: unknown }; result: unknown };
  snapshot: { params: { id?: string } | undefined; result: { id: string; frame: number } };
  restore: { params: { id: string }; result: { frame: number } };
  replay: { params: { trace: TraceV1; until?: number }; result: ReplayResult };
  events: { params: { sinceFrame?: number; type?: string } | undefined; result: GameEvent[] };
  metrics: { params: Record<string, never> | undefined; result: Metrics };
  ui: { params: Record<string, never> | undefined; result: UiNode[] };
  screenshot: { params: Record<string, never> | undefined; result: { dataUrl: string } };
  raw: { params: { op: string; args?: unknown }; result: unknown };
}

export interface ProtocolRequest<M extends ProtocolMethod = ProtocolMethod> {
  id?: string | number;
  method: M;
  params?: ProtocolMap[M]["params"];
}

export type ProtocolErrorCode = "bad_request" | "unknown_method" | "unsupported" | "not_found" | "game_error";

export type ProtocolResponse<M extends ProtocolMethod = ProtocolMethod> =
  | { id?: string | number; ok: true; result: ProtocolMap[M]["result"] }
  | { id?: string | number; ok: false; error: { code: ProtocolErrorCode; message: string } };

/** What a protocol target must implement. Sync or async results are both fine. */
export interface GameControl {
  hello(): HelloResult | Promise<HelloResult>;
  reset(o: { seed: number; level?: string }): unknown;
  step(frames: number, input?: InputFrame): StepResult | Promise<StepResult>;
  getState(): unknown;
  query(sel?: Selector): Entity[] | Promise<Entity[]>;
  call(cmd: string, args?: unknown): unknown;
  snapshot(id?: string): string | Promise<string>;
  restore(id: string): unknown;
  replay(trace: TraceV1, opts?: { until?: number }): ReplayResult | Promise<ReplayResult>;
  events(sinceFrame?: number): GameEvent[] | Promise<GameEvent[]>;
  metrics(): Metrics | Promise<Metrics>;
  ui(): UiNode[] | Promise<UiNode[]>;
  screenshot?(): string | Promise<string>;
  raw?(op: string, args?: unknown): unknown;
}
