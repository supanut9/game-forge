// Toy platformer used by the kit tests: move/jump with gravity, collect coins spawned with ctx.rng.
import type { Ctx, Entity, GameDefinition, InputFrame, Rng } from "../../../../../src/core/types.ts";

interface Coin {
  id: string;
  x: number;
  y: number;
}
interface State {
  level: string;
  width: number;
  coinEvery: number;
  player: { x: number; y: number; vx: number; vy: number; onGround: boolean };
  coins: Coin[];
  nextCoinId: number;
  score: number;
  jumps: number;
}

const game: GameDefinition<State> = {
  id: "toy-game",
  fixedDt: 1 / 60,
  levels: ["flat", "wide"],
  init({ level, data }) {
    const lv = data.levels[level ?? "flat"];
    const p = data.player;
    return {
      level: level ?? "flat",
      width: lv.width,
      coinEvery: lv.coinEvery,
      player: { x: p.startX, y: p.ground, vx: 0, vy: 0, onGround: true },
      coins: [],
      nextCoinId: 1,
      score: 0,
      jumps: 0,
    };
  },
  step(s, input: InputFrame, ctx: Ctx) {
    const p = ctx.data.player;
    const pl = s.player;
    pl.vx = (input.right ? p.speed : 0) - (input.left ? p.speed : 0);
    if (input.jump && pl.onGround) {
      pl.vy = -p.jump;
      pl.onGround = false;
      s.jumps++;
      ctx.emit({ type: "jump" });
    }
    pl.vy += p.gravity;
    pl.x = Math.max(0, Math.min(s.width, pl.x + pl.vx));
    pl.y += pl.vy;
    if (pl.y >= p.ground) {
      pl.y = p.ground;
      pl.vy = 0;
      pl.onGround = true;
    }
    if (ctx.frame % s.coinEvery === 0) {
      s.coins.push({ id: `coin${s.nextCoinId++}`, x: ctx.rng.int(0, s.width), y: p.ground });
    }
    s.coins = s.coins.filter((c) => {
      if (Math.abs(c.x - pl.x) <= p.pickupRadius && Math.abs(c.y - pl.y) <= p.pickupRadius) {
        s.score++;
        ctx.emit({ type: "coin", id: c.id });
        return false;
      }
      return true;
    });
  },
  entities(s): Entity[] {
    return [{ id: "player", type: "player", x: s.player.x, y: s.player.y }, ...s.coins.map((c) => ({ id: c.id, type: "coin", x: c.x, y: c.y }))];
  },
  commands: {
    spawn(s, args: { type: string; x: number; y?: number }, ctx) {
      if (args.type !== "coin") throw new Error(`spawn: unknown type ${args.type} (only coin)`);
      const c = { id: `coin${s.nextCoinId++}`, x: args.x, y: args.y ?? ctx.data.player.ground };
      s.coins.push(c);
      ctx.emit({ type: "spawned", id: c.id });
      return c;
    },
    give(s, args: { score: number }) {
      s.score += args.score;
      return s.score;
    },
  },
  bot(s, rng: Rng): InputFrame {
    const target = s.coins[0];
    const dir = target ? Math.sign(target.x - s.player.x) : rng.pick([-1, 1]);
    return { right: dir > 0, left: dir < 0, jump: rng.next() < 0.02 };
  },
  metrics: (s) => ({ score: s.score, jumps: s.jumps }),
  done: (s) => s.score >= 5,
  ui: (s) => [{ id: "score", text: `Score ${s.score}`, x: 8, y: 8, w: 80, h: 16, fontPx: 12 }],
};

export default game;
