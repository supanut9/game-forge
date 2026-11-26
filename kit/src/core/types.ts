// Core contract types for every Game Forge game. Game logic code depends only on these.
// Rules: no Math.random / Date.now / setTimeout in core — only ctx.rng and ctx.frame.

export type InputFrame = Record<string, boolean | number>;
export type GameEvent = { type: string; frame?: number; [k: string]: unknown };
export type GameData = Record<string, any>; // data/*.json|yaml keyed by basename

export interface Rng {
  next(): number;
  int(min: number, max: number): number;
  pick<T>(a: T[]): T;
  state(): number;
}

export interface Ctx {
  rng: Rng;
  frame: number;
  dt: number;
  data: GameData;
  emit(e: GameEvent): void;
}

export interface Entity {
  id: string;
  type: string;
  x?: number;
  y?: number;
  [k: string]: unknown;
}

export interface Selector {
  type?: string;
  id?: string;
  within?: { x: number; y: number; r: number };
}

export interface UiNode {
  id: string;
  text?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fontPx?: number;
  fg?: string;
  bg?: string;
  screen?: string;
  links?: string[];
}

export interface GameDefinition<S = any> {
  id: string;
  fixedDt: number; // e.g. 1/60
  levels?: string[];
  init(o: { seed: number; level?: string; data: GameData }): S;
  step(state: S, input: InputFrame, ctx: Ctx): void; // mutate in place, deterministic
  entities?(state: S): Entity[]; // default: state.entities ?? []
  commands?: Record<string, (state: S, args: any, ctx: Ctx) => unknown>; // spawn, give, setVar …
  bot?(state: S, rng: Rng): InputFrame; // for sweeps
  metrics?(state: S): Record<string, number>; // for sweeps
  done?(state: S): boolean; // run over (win/lose)
  ui?(state: S): UiNode[];
}
