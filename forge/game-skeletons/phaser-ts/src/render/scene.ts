// Phaser only draws. The rules live in src/core and run at a fixed dt through the kit's headless game;
// this scene feeds keyboard input in and reads game.state out. Shapes only — no external art yet.
import * as Phaser from "phaser";
import type { GameEvent, InputFrame, UiNode } from "@supanut9/game-forge-kit/core";
import type { State } from "../core/index.ts";
import { Hud } from "../ui/hud.ts";

/** What the scene needs from the kit's HeadlessGame (createHeadless). */
export interface LiveGame {
  readonly state: State;
  readonly def: { fixedDt: number };
  step(frames: number, input?: InputFrame): { frame: number; events: GameEvent[] };
  ui(): UiNode[];
}

export interface SceneOptions {
  /** Don't advance the game from the render loop (agents drive it via window.__GAME__). URL: ?manual */
  manual?: boolean;
}

const COLORS = {
  sky: 0x10141f,
  ground: 0x2b3245,
  groundTop: 0x4a5673,
  platform: 0x5b6b8f,
  player: 0x6f86a8,
  playerDash: 0xffd27a,
  eye: 0xf4f1e8,
  ember: 0xff9a3d,
  emberCore: 0xffe2a8,
  prop: 0x8a8f99,
  burst: 0xffc46b,
};

/** Arrow keys / WASD to move, Up / W / Space / Z to jump, Shift / X to dash, Down / S to drop. */
const KEYS = {
  left: ["LEFT", "A"],
  right: ["RIGHT", "D"],
  jump: ["UP", "W", "SPACE", "Z"],
  dash: ["SHIFT", "X"],
  down: ["DOWN", "S"],
} as const;

interface Burst { x: number; y: number; life: number }

export class PlayScene extends Phaser.Scene {
  private gfx!: Phaser.GameObjects.Graphics;
  private hud!: Hud;
  private keys: Partial<Record<keyof typeof KEYS, Phaser.Input.Keyboard.Key[]>> = {};
  private acc = 0;
  private paused = false;
  private bursts: Burst[] = [];

  constructor(
    private readonly game_: LiveGame,
    private readonly opts: SceneOptions = {},
  ) {
    super({ key: "play" });
  }

  setPaused(p: boolean) {
    this.paused = p;
    this.acc = 0;
  }

  create() {
    this.cameras.main.setBackgroundColor(COLORS.sky);
    this.gfx = this.add.graphics();
    this.hud = new Hud(this);
    const kb = this.input.keyboard;
    if (kb) {
      for (const [action, names] of Object.entries(KEYS)) {
        // enableCapture = false: never swallow keys, so the dev panel's text fields keep working.
        this.keys[action as keyof typeof KEYS] = names.map((n) => kb.addKey(n, false));
      }
    }
    this.draw();
  }

  /** Current keyboard state as an InputFrame (all actions present, so traces stay sparse). */
  private readInput(): InputFrame {
    const out: InputFrame = {};
    for (const action of Object.keys(KEYS) as Array<keyof typeof KEYS>) out[action] = (this.keys[action] ?? []).some((k) => k.isDown);
    return out;
  }

  update(_time: number, deltaMs: number) {
    if (!this.opts.manual && !this.paused) {
      const dt = this.game_.def.fixedDt;
      this.acc += Math.min(deltaMs, 250) / 1000; // clamp so a background tab doesn't fast-forward
      const input = this.readInput();
      while (this.acc >= dt) {
        const { events } = this.game_.step(1, input);
        for (const e of events) this.onEvent(e);
        this.acc -= dt;
      }
    }
    this.draw();
  }

  private onEvent(e: GameEvent) {
    if (e.type === "collect" && typeof e.x === "number" && typeof e.y === "number") this.bursts.push({ x: e.x, y: e.y, life: 18 });
  }

  /** Redraw from game.state. Public so the bridge can redraw after agent-driven steps. */
  draw() {
    const s = this.game_.state;
    if (!s || !this.gfx) return;
    const g = this.gfx;
    g.clear();

    g.fillStyle(COLORS.ground, 1).fillRect(s.ground.x, s.ground.y, s.ground.w, s.ground.h);
    g.fillStyle(COLORS.groundTop, 1).fillRect(s.ground.x, s.ground.y, s.ground.w, 3);
    g.fillStyle(COLORS.platform, 1);
    for (const p of s.platforms) g.fillRect(p.x, p.y, p.w, p.h);

    const pulse = 1 + 0.15 * Math.sin(s.frame / 6);
    for (const e of s.embers) {
      g.fillStyle(COLORS.ember, 1).fillCircle(e.x, e.y, e.r * pulse);
      g.fillStyle(COLORS.emberCore, 1).fillCircle(e.x, e.y, e.r * 0.45);
    }
    g.fillStyle(COLORS.prop, 1);
    for (const pr of s.props) g.fillRect(pr.x - 6, pr.y - 6, 12, 12);

    const pl = s.player;
    g.fillStyle(pl.dashFrames > 0 ? COLORS.playerDash : COLORS.player, 1).fillRect(pl.x, pl.y, pl.w, pl.h);
    const eyeX = pl.facing > 0 ? pl.x + pl.w - 4 : pl.x + 1;
    g.fillStyle(COLORS.eye, 1).fillRect(eyeX, pl.y + 5, 3, 3);

    this.bursts = this.bursts.filter((b) => --b.life > 0);
    for (const b of this.bursts) {
      g.lineStyle(2, COLORS.burst, b.life / 18).strokeCircle(b.x, b.y, 6 + (18 - b.life) * 1.2);
    }

    this.hud.draw(this.game_.ui());
  }
}
