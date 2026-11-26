import type { Rng } from "./types.ts";

/** Seeded PRNG (mulberry32). The whole generator state is one uint32, so it serializes as a number. */
export interface SeededRng extends Rng {
  /** Restore a value previously returned by state(). */
  setState(s: number): void;
}

/** Mix an arbitrary integer seed into a well-spread uint32 (so seeds 1, 2, 3 do not start correlated). */
export function hashSeed(seed: number): number {
  if (!Number.isFinite(seed)) throw new Error(`rng: seed must be a finite number (got ${seed})`);
  let h = (Math.trunc(seed) ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** Create a deterministic RNG from a seed. Same seed → same sequence on every platform. */
export function createRng(seed: number): SeededRng {
  let s = hashSeed(seed);
  const next = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int(min: number, max: number): number {
      if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
        throw new Error(`rng.int(min, max) needs integers with min <= max (got ${min}, ${max})`);
      }
      return min + Math.floor(next() * (max - min + 1));
    },
    pick<T>(a: T[]): T {
      if (!Array.isArray(a) || a.length === 0) throw new Error("rng.pick() needs a non-empty array");
      return a[Math.floor(next() * a.length)] as T;
    },
    state: () => s,
    setState(v: number) {
      if (!Number.isInteger(v) || v < 0 || v > 0xffffffff) throw new Error(`rng.setState() needs a uint32 from rng.state() (got ${v})`);
      s = v >>> 0;
    },
  };
}
