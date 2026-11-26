// __GAME_NAME__ — deterministic game rules (no Phaser, no clock, no Math.random).
// Every random choice goes through ctx.rng; every time value comes from ctx.frame / fixedDt.
// The renderer (src/render) only reads state; the CLI (`game test`, `game sweep`) runs this file headless.
import type { Ctx, Entity, GameData, GameDefinition, InputFrame, Rng, UiNode } from "@supanut9/game-forge-kit/core";

export const FIXED_DT = 1 / 60;
export const VIEW_W = 640;
export const VIEW_H = 360;

// ---------- feel (data/feel.json, built from design/02-feel.yaml) ----------

export interface FeelData {
  tile_px: number;
  jump: { height_tiles: number; time_to_apex_s: number; fall_gravity_mult: number; coyote_ms: number; input_buffer_ms: number };
  run: { top_speed_tiles_s: number; accel_frames: number };
  dash: { distance_tiles: number; duration_frames: number; cooldown_frames: number; air: boolean };
}

/** Used only when data/feel.json is missing (e.g. a unit test that passes no data). Keep in sync with data/feel.json. */
export const DEFAULT_FEEL: FeelData = {
  tile_px: 16,
  jump: { height_tiles: 3.5, time_to_apex_s: 0.34, fall_gravity_mult: 1.6, coyote_ms: 90, input_buffer_ms: 120 },
  run: { top_speed_tiles_s: 9, accel_frames: 4 },
  dash: { distance_tiles: 6, duration_frames: 8, cooldown_frames: 60, air: false },
};

// ---------- rules (data/rules.json, built from design/01-loop.md) ----------

export interface RulesData {
  player: { w_px: number; h_px: number; hp: number };
  ember: { radius_px: number };
}

export const DEFAULT_RULES: RulesData = { player: { w_px: 12, h_px: 22, hp: 3 }, ember: { radius_px: 6 } };

/** Physics numbers in pixels / seconds / frames, derived from the designer-facing feel numbers. */
export interface Physics {
  tile: number;
  jumpHeight: number; // px
  gRise: number; // px/s² while rising: g = 2h / t²
  gFall: number; // px/s² while falling: g · fall_gravity_mult
  jumpVelocity: number; // px/s at takeoff: v0 = 2h / t
  runSpeed: number; // px/s
  runAccel: number; // px/s gained (or lost) per frame
  dashSpeed: number; // px/s during a dash
  dashFrames: number;
  dashCooldown: number; // frames
  dashAir: boolean;
  coyoteFrames: number;
  bufferFrames: number;
}

export function deriveFeel(feel: FeelData = DEFAULT_FEEL, dt = FIXED_DT): Physics {
  const tile = feel.tile_px;
  const h = feel.jump.height_tiles * tile;
  const t = feel.jump.time_to_apex_s;
  const gRise = (2 * h) / (t * t);
  const runSpeed = feel.run.top_speed_tiles_s * tile;
  const dashFrames = Math.max(1, Math.round(feel.dash.duration_frames));
  return {
    tile,
    jumpHeight: h,
    gRise,
    gFall: gRise * feel.jump.fall_gravity_mult,
    jumpVelocity: (2 * h) / t,
    runSpeed,
    runAccel: runSpeed / Math.max(1, feel.run.accel_frames),
    dashSpeed: (feel.dash.distance_tiles * tile) / (dashFrames * dt),
    dashFrames,
    dashCooldown: Math.max(0, Math.round(feel.dash.cooldown_frames)),
    dashAir: !!feel.dash.air,
    coyoteFrames: Math.round(feel.jump.coyote_ms / 1000 / dt),
    bufferFrames: Math.round(feel.jump.input_buffer_ms / 1000 / dt),
  };
}

// ---------- state ----------

export interface Rect { x: number; y: number; w: number; h: number }
export interface Ember { id: string; x: number; y: number; r: number }
export interface Prop { id: string; type: string; x: number; y: number; [k: string]: unknown }

export interface Player {
  x: number; // left edge, px
  y: number; // top edge, px (y grows downward, like the screen)
  w: number;
  h: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  onGround: boolean;
  coyote: number; // frames left in which a jump still counts after walking off a ledge
  buffer: number; // frames left in which an early jump press is remembered
  dashFrames: number; // frames left in the current dash
  dashCooldown: number; // frames until the next dash is allowed
  dropFrames: number; // frames left falling through one-way platforms
  jumping: boolean;
  airFrames: number;
  takeoffY: number;
  jumpPeak: number; // px above takeoff reached by the last jump
  jumpPeakTiles: number;
  jumpApexS: number; // seconds from takeoff to the apex of the last jump
  reach: number; // current jump height in px (from feel), for the bot and the renderer
  hp: number;
  maxHp: number;
  embers: number;
}

export interface LevelData {
  width: number;
  height: number;
  ground_y: number;
  spawn: { x: number; y?: number };
  platforms: Rect[];
  embers: { initial: Array<{ x: number; y: number }>; spawn_every_frames: number; max_alive: number; goal: number };
}

export interface State {
  level: string;
  seed: number;
  frame: number;
  bounds: { w: number; h: number };
  ground: Rect;
  platforms: Rect[]; // one-way: land on top, jump up through, press down to drop
  embers: Ember[];
  props: Prop[]; // anything spawned with a type the rules don't know yet
  spawnPoint: { x: number; y: number };
  rules: { spawnEvery: number; maxAlive: number; goal: number; emberR: number };
  player: Player;
  stats: { jumps: number; dashes: number; collected: number; falls: number };
  vars: Record<string, unknown>;
  held: { jump: boolean; dash: boolean; down: boolean }; // last frame's buttons, for press edges
  nextId: number;
  won: boolean;
}

/** Built-in test level: flat ground, no platforms, no automatic embers. Scenarios use it so level edits don't break them. */
export const TEST_FLAT: LevelData = {
  width: VIEW_W,
  height: VIEW_H,
  ground_y: 320,
  spawn: { x: 16 },
  platforms: [],
  embers: { initial: [], spawn_every_frames: 0, max_alive: 0, goal: 0 },
};

export const LEVELS = ["level_1", "test_flat"] as const;

function levelData(level: string, data: GameData): LevelData {
  if (level === "test_flat") return TEST_FLAT;
  const l = data?.[level] as LevelData | undefined;
  if (!l) throw new Error(`level "${level}" has no data/${level}.json. Levels: ${LEVELS.join(", ")}`);
  return l;
}

function feelOf(data: GameData | undefined): FeelData {
  return (data?.feel as FeelData | undefined) ?? DEFAULT_FEEL;
}

function rulesOf(data: GameData | undefined): RulesData {
  return (data?.rules as RulesData | undefined) ?? DEFAULT_RULES;
}

export function initState(o: { seed: number; level?: string; data: GameData }): State {
  const level = o.level ?? LEVELS[0];
  const l = levelData(level, o.data);
  const rules = rulesOf(o.data);
  const pw = rules.player.w_px;
  const phh = rules.player.h_px;
  const ground: Rect = { x: 0, y: l.ground_y, w: l.width, h: l.height - l.ground_y };
  const sx = l.spawn.x;
  const sy = l.spawn.y ?? l.ground_y - phh;
  const s: State = {
    level,
    seed: o.seed,
    frame: 0,
    bounds: { w: l.width, h: l.height },
    ground,
    platforms: l.platforms.map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h })),
    embers: [],
    props: [],
    spawnPoint: { x: sx, y: sy },
    rules: { spawnEvery: l.embers.spawn_every_frames, maxAlive: l.embers.max_alive, goal: l.embers.goal, emberR: rules.ember.radius_px },
    player: {
      x: sx, y: sy, w: pw, h: phh, vx: 0, vy: 0, facing: 1,
      onGround: sy + phh >= l.ground_y, coyote: 0, buffer: 0, dashFrames: 0, dashCooldown: 0, dropFrames: 0,
      jumping: false, airFrames: 0, takeoffY: sy, jumpPeak: 0, jumpPeakTiles: 0, jumpApexS: 0, reach: deriveFeel(feelOf(o.data)).jumpHeight,
      hp: rules.player.hp, maxHp: rules.player.hp, embers: 0,
    },
    stats: { jumps: 0, dashes: 0, collected: 0, falls: 0 },
    vars: {},
    held: { jump: false, dash: false, down: false },
    nextId: 1,
    won: false,
  };
  for (const e of l.embers.initial) addEmber(s, e.x, e.y);
  return s;
}

function addEmber(s: State, x: number, y: number): string {
  const id = `ember-${s.nextId++}`;
  s.embers.push({ id, x, y, r: s.rules.emberR });
  return id;
}

const btn = (v: boolean | number | undefined) => (typeof v === "number" ? v !== 0 : !!v);

function overlapX(p: Player, r: Rect) {
  return p.x + p.w > r.x && p.x < r.x + r.w;
}

// ---------- step ----------

export function step(s: State, input: InputFrame, ctx: Ctx): void {
  const ph = deriveFeel(feelOf(ctx.data), ctx.dt);
  const p = s.player;
  const dt = ctx.dt;
  p.reach = ph.jumpHeight;
  const left = btn(input.left);
  const right = btn(input.right);
  const jump = btn(input.jump);
  const dash = btn(input.dash);
  const down = btn(input.down);
  const jumpPressed = jump && !s.held.jump;
  const dashPressed = dash && !s.held.dash;
  const downPressed = down && !s.held.down;
  s.held = { jump, dash, down };

  if (p.dashCooldown > 0) p.dashCooldown--;
  if (p.dropFrames > 0) p.dropFrames--;
  if (jumpPressed) p.buffer = ph.bufferFrames + 1;
  else if (p.buffer > 0) p.buffer--;

  const dir = (right ? 1 : 0) - (left ? 1 : 0);
  if (dir !== 0 && p.dashFrames === 0) p.facing = dir as 1 | -1;

  // Dash: fixed distance over dash.duration_frames, gravity off, ground only unless dash.air.
  if (dashPressed && p.dashFrames === 0 && p.dashCooldown === 0 && (p.onGround || ph.dashAir)) {
    p.dashFrames = ph.dashFrames;
    p.dashCooldown = ph.dashCooldown;
    p.vy = 0;
    s.stats.dashes++;
    ctx.emit({ type: "dash", x: p.x, y: p.y, dir: p.facing });
  }

  // Jump: buffered press + on ground (or within coyote time).
  let jumpedNow = false;
  if (p.buffer > 0 && p.dashFrames === 0 && (p.onGround || p.coyote > 0)) {
    p.vy = -ph.jumpVelocity;
    p.onGround = false;
    p.coyote = 0;
    p.buffer = 0;
    p.jumping = true;
    p.airFrames = 0;
    p.takeoffY = p.y;
    p.jumpPeak = 0;
    jumpedNow = true;
    s.stats.jumps++;
    ctx.emit({ type: "jump", x: p.x, y: p.y });
  } else if (downPressed && p.onGround && p.y + p.h < s.ground.y - 0.01) {
    p.dropFrames = 8; // drop through a one-way platform
    p.onGround = false;
  }

  // Horizontal velocity.
  if (p.dashFrames > 0) {
    p.vx = p.facing * ph.dashSpeed;
  } else {
    const target = dir * ph.runSpeed;
    if (Math.abs(p.vx) > ph.runSpeed) p.vx = Math.sign(p.vx) * ph.runSpeed; // leaving a dash
    if (p.vx < target) p.vx = Math.min(target, p.vx + ph.runAccel);
    else if (p.vx > target) p.vx = Math.max(target, p.vx - ph.runAccel);
  }

  // Vertical motion: exact for constant gravity within a frame, so the apex matches the feel numbers.
  const prevBottom = p.y + p.h;
  if (p.dashFrames > 0) {
    p.vy = 0;
  } else {
    const g = p.vy < 0 ? ph.gRise : ph.gFall;
    if (p.jumping && p.vy < 0 && p.vy + g * dt >= 0) {
      // Apex happens inside this frame: record it analytically.
      const tIn = -p.vy / g;
      const apexY = p.y - (p.vy * p.vy) / (2 * g);
      p.jumpPeak = Math.max(p.jumpPeak, p.takeoffY - apexY);
      p.jumpPeakTiles = p.jumpPeak / ph.tile;
      p.jumpApexS = p.airFrames * dt + tIn;
    }
    p.y += p.vy * dt + 0.5 * g * dt * dt;
    p.vy += g * dt;
  }
  p.x += p.vx * dt;
  if (p.dashFrames > 0) p.dashFrames--;

  // Level bounds: walls stop a dash.
  const maxX = s.bounds.w - p.w;
  if (p.x < 0 || p.x > maxX) {
    p.x = Math.min(maxX, Math.max(0, p.x));
    p.vx = 0;
    p.dashFrames = 0;
  }

  // Landing: solid ground, then one-way platforms (only when moving down and coming from above).
  const wasOnGround = p.onGround;
  let landed = false;
  const bottom = p.y + p.h;
  if (bottom >= s.ground.y && overlapX(p, s.ground)) {
    p.y = s.ground.y - p.h;
    landed = true;
  } else if (p.vy >= 0 && p.dropFrames === 0) {
    for (const r of s.platforms) {
      if (overlapX(p, r) && prevBottom <= r.y + 0.01 && bottom >= r.y - 0.01) {
        p.y = r.y - p.h;
        landed = true;
        break;
      }
    }
  }
  if (landed) {
    if (!wasOnGround && !jumpedNow) ctx.emit({ type: "land", x: p.x, y: p.y, airFrames: p.airFrames });
    p.vy = 0;
    p.onGround = true;
    p.jumping = false;
    p.airFrames = 0;
    p.coyote = 0;
  } else {
    if (wasOnGround && !jumpedNow) p.coyote = ph.coyoteFrames;
    else if (p.coyote > 0) p.coyote--;
    p.onGround = false;
    p.airFrames++;
    if (p.jumping) {
      p.jumpPeak = Math.max(p.jumpPeak, p.takeoffY - p.y);
      p.jumpPeakTiles = p.jumpPeak / ph.tile;
    }
  }

  // Fell out of the level: lose a heart, respawn.
  if (p.y > s.bounds.h + 64) {
    p.hp = Math.max(0, p.hp - 1);
    s.stats.falls++;
    ctx.emit({ type: "hurt", cause: "fall", hp: p.hp });
    Object.assign(p, { x: s.spawnPoint.x, y: s.spawnPoint.y, vx: 0, vy: 0, dashFrames: 0, jumping: false, onGround: false });
  }

  // Collect embers (circle vs player box).
  for (let i = s.embers.length - 1; i >= 0; i--) {
    const e = s.embers[i]!;
    const cx = Math.max(p.x, Math.min(e.x, p.x + p.w));
    const cy = Math.max(p.y, Math.min(e.y, p.y + p.h));
    if ((cx - e.x) ** 2 + (cy - e.y) ** 2 <= e.r * e.r) {
      s.embers.splice(i, 1);
      p.embers++;
      s.stats.collected++;
      ctx.emit({ type: "collect", id: e.id, x: e.x, y: e.y, total: p.embers });
    }
  }
  if (!s.won && s.rules.goal > 0 && p.embers >= s.rules.goal) {
    s.won = true;
    ctx.emit({ type: "win", embers: p.embers });
  }

  // Spawn embers on a random surface, within jump reach of it.
  s.frame++;
  if (s.rules.spawnEvery > 0 && s.frame % s.rules.spawnEvery === 0 && s.embers.length < s.rules.maxAlive) {
    const surfaces = [s.ground, ...s.platforms];
    const r = ctx.rng.pick(surfaces);
    const margin = s.rules.emberR + 4;
    const x = Math.round(r.x + margin + ctx.rng.next() * Math.max(0, r.w - 2 * margin));
    const y = r.y - 12 - ctx.rng.int(0, 2) * 12;
    const id = addEmber(s, x, y);
    ctx.emit({ type: "spawn", entity: "ember", id, x, y });
  }
}

// ---------- read-only views ----------

export function entities(s: State): Entity[] {
  const p = s.player;
  return [
    { id: "player", type: "player", x: p.x, y: p.y, w: p.w, h: p.h, hp: p.hp, embers: p.embers },
    ...s.embers.map((e) => ({ id: e.id, type: "ember", x: e.x, y: e.y, r: e.r })),
    ...s.platforms.map((r, i) => ({ id: `platform-${i}`, type: "platform", x: r.x, y: r.y, w: r.w, h: r.h })),
    ...s.props.map((pr) => ({ ...pr })),
  ];
}

export function ui(s: State): UiNode[] {
  const p = s.player;
  const nodes: UiNode[] = [
    {
      id: "hud.embers",
      text: s.rules.goal > 0 ? `Embers ${p.embers}/${s.rules.goal}` : `Embers ${p.embers}`,
      x: 8, y: 8, w: 168, h: 24, fontPx: 16, fg: "#ffd27a", bg: "#141821", screen: "hud",
    },
    {
      id: "hud.hearts",
      text: "♥".repeat(p.hp) + "♡".repeat(Math.max(0, p.maxHp - p.hp)),
      x: s.bounds.w - 8 - 80, y: 8, w: 80, h: 24, fontPx: 16, fg: "#ff8a8a", bg: "#141821", screen: "hud",
    },
  ];
  if (s.won) {
    nodes.push({ id: "hud.win", text: "All embers collected!", x: s.bounds.w / 2 - 140, y: 140, w: 280, h: 40, fontPx: 20, fg: "#141821", bg: "#ffd27a", screen: "hud" });
  }
  return nodes;
}

/** Highest surface whose top is at or below y and spans x (the floor under a point). */
function floorUnder(s: State, x: number, y: number): Rect {
  let best = s.ground;
  for (const r of s.platforms) if (x >= r.x && x <= r.x + r.w && r.y >= y && r.y < best.y) best = r;
  return best;
}

/** Sweep bot: walk to the nearest ember; climb via a reachable platform when it is too high; drop when it is below. */
export function bot(s: State, rng: Rng): InputFrame {
  const p = s.player;
  const input: InputFrame = { left: false, right: false, jump: false, dash: false, down: false };
  const cx = p.x + p.w / 2;
  const feet = p.y + p.h;
  let target: Ember | undefined;
  let bestD = Infinity;
  for (const e of s.embers) {
    const d = Math.abs(e.x - cx) + Math.abs(e.y - feet);
    if (d < bestD) { bestD = d; target = e; }
  }
  if (!target) return input;
  if (!p.onGround) {
    // Commit to the jump: keep moving the way we faced at takeoff, steer only when the ember is right here.
    const near = Math.abs(target.x - cx) < 32 && Math.abs(target.y - (p.y + p.h / 2)) < 48;
    const dir = near ? Math.sign(target.x - cx) : p.facing;
    if (dir > 0) input.right = true;
    else if (dir < 0) input.left = true;
    return input;
  }
  const reach = p.reach - 6;
  const here = floorUnder(s, cx, feet - 1);
  const there = floorUnder(s, target.x, target.y);
  let aimX = target.x;
  let wantJump = false;
  let wantDrop = false;
  if (there === here) {
    wantJump = target.y < p.y && Math.abs(target.x - cx) < 24;
  } else if (there.y < here.y) {
    // Too high: climb to `there` if reachable, else to the reachable platform nearest the ember.
    let step: Rect | undefined = here.y - there.y <= reach ? there : undefined;
    if (!step) {
      let bestStep = Infinity;
      for (const r of s.platforms) {
        if (r.y >= here.y || here.y - r.y > reach || r.y <= there.y) continue;
        const d = Math.abs(r.x + r.w / 2 - target.x);
        if (d < bestStep) { bestStep = d; step = r; }
      }
    }
    if (step) {
      aimX = Math.min(step.x + step.w - p.w, Math.max(step.x + p.w, target.x));
      const gap = cx < step.x ? step.x - (p.x + p.w) : cx > step.x + step.w ? p.x - (step.x + step.w) : 0;
      wantJump = gap <= 24;
    }
  } else {
    wantDrop = here !== s.ground && Math.abs(target.x - cx) < 20;
  }
  const dx = aimX - cx;
  if (dx > 3) input.right = true;
  else if (dx < -3) input.left = true;
  if (p.onGround && !s.held.jump && wantJump) input.jump = true;
  if (p.onGround && !s.held.down && wantDrop) input.down = true;
  if (p.onGround && !s.held.dash && p.dashCooldown === 0 && Math.abs(dx) > 120 && rng.next() < 0.1) input.dash = true;
  if (p.onGround && !s.held.jump && rng.next() < 0.005) input.jump = true; // a little variety per seed
  return input;
}

export function metrics(s: State): Record<string, number> {
  return {
    embers: s.player.embers,
    frames: s.frame,
    jumps: s.stats.jumps,
    dashes: s.stats.dashes,
    falls: s.stats.falls,
    hp: s.player.hp,
    won: s.won ? 1 : 0,
  };
}

function setDotted(target: Record<string, any>, path: string, value: unknown): unknown {
  const keys = path.split(".");
  let o: any = target;
  for (const k of keys.slice(0, -1)) {
    if (o[k] === undefined || o[k] === null || typeof o[k] !== "object") throw new Error(`setVar: "${path}" — "${k}" is not an object in the state`);
    o = o[k];
  }
  const last = keys[keys.length - 1]!;
  const previous = o[last];
  o[last] = value;
  return previous;
}

const definition: GameDefinition<State> = {
  id: "__GAME_SLUG__",
  fixedDt: FIXED_DT,
  levels: [...LEVELS],
  init: initState,
  step,
  entities,
  commands: {
    /** spawn { type: "ember" | "platform" | <any>, x, y, ...props } → new entity id */
    spawn(s, args: { type?: string; x?: number; y?: number; w?: number; h?: number; [k: string]: unknown }) {
      const { type = "ember", x = 0, y = 0, ...rest } = args ?? {};
      if (type === "ember") return addEmber(s, x, y);
      if (type === "platform") {
        s.platforms.push({ x, y, w: Number(rest.w ?? 48), h: Number(rest.h ?? 8) });
        return `platform-${s.platforms.length - 1}`;
      }
      const id = `${type}-${s.nextId++}`;
      s.props.push({ ...rest, id, type, x, y });
      return id;
    },
    /** give { item: "ember" | "hp", n } → the new count */
    give(s, args: { item?: string; n?: number }) {
      const n = args?.n ?? 1;
      const item = args?.item ?? "ember";
      if (item === "ember") return (s.player.embers += n);
      if (item === "hp") return (s.player.hp = Math.min(s.player.maxHp, s.player.hp + n));
      throw new Error(`give: unknown item "${item}" (known: ember, hp)`);
    },
    /** setVar { path: "player.hp", value } — dotted path in the state; a bare name goes to state.vars */
    setVar(s, args: { path?: string; name?: string; value?: unknown }) {
      const path = args?.path ?? args?.name;
      if (!path) throw new Error('setVar needs { "path": "player.hp", "value": 3 }');
      if (!path.includes(".") && !(path in s)) return setDotted(s.vars, path, args.value);
      return setDotted(s as unknown as Record<string, any>, path, args.value);
    },
  },
  bot,
  metrics,
  done: (s) => s.won || s.player.hp <= 0,
  ui,
};

export default definition;
