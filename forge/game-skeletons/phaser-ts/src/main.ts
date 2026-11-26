// Boot: load data/, start the deterministic game, expose window.__GAME__, draw it with Phaser,
// and add the dev panel (dev server) or just the F8 feedback key (static / playtest builds).
// URL params: ?seed=7  ?level=test_flat  ?manual (render only; drive the game through window.__GAME__)
import * as Phaser from "phaser";
import { createHeadless } from "@supanut9/game-forge-kit/ts-core";
import { exposeBridge } from "@supanut9/game-forge-kit/browser";
import { mountDevPanel, mountFeedbackKey, type Variant } from "@supanut9/game-forge-kit/devpanel";
import def, { VIEW_H, VIEW_W, type State } from "./core/index.ts";
import { PlayScene } from "./render/scene.ts";

const basename = (p: string) => p.split("/").pop()!.replace(/\.json$/, "");

// data/*.json keyed by basename — the same shape `game` CLI commands load.
const dataModules = import.meta.glob<Record<string, unknown>>("../data/*.json", { eager: true, import: "default" });
const data: Record<string, any> = {};
const files: Record<string, string> = {};
for (const [path, mod] of Object.entries(dataModules)) {
  data[basename(path)] = structuredClone(mod);
  files[basename(path)] = path.replace(/^\.\.\//, "");
}
const variants: Record<string, Variant> = {};
for (const [path, mod] of Object.entries(import.meta.glob<Variant>("../data/variants/*.json", { eager: true, import: "default" }))) {
  variants[basename(path)] = mod;
}

const params = new URLSearchParams(location.search);
const seed = Number(params.get("seed") ?? 1) || 1;
const level = params.get("level") ?? def.levels?.[0];

const game = createHeadless<State>(def, { data, seed, level });
const restart = () => game.reset({ seed, level });
restart();

const scene = new PlayScene(game, { manual: params.has("manual") });

const phaser = new Phaser.Game({
  type: Phaser.AUTO,
  parent: "game",
  width: VIEW_W,
  height: VIEW_H,
  backgroundColor: "#10141f",
  pixelArt: true,
  render: { preserveDrawingBuffer: true }, // screenshot() and the feedback key read the WebGL canvas
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene,
});

const canvas = () => phaser.canvas;
exposeBridge(game, {
  canvas,
  onStep: () => scene.draw(),
  extra: { pause: () => scene.setPaused(true), resume: () => scene.setPaused(false) },
});

if (import.meta.env.DEV) {
  mountDevPanel({ game, data, files, variants, canvas, dev: true, onPause: (p) => scene.setPaused(p), onReset: restart });
} else {
  mountFeedbackKey({ game, canvas, dev: false, onPause: (p) => scene.setPaused(p) });
}
