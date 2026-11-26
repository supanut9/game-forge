// Draws the core's ui() nodes. Layout, text and colors come from src/core (so `game ui-check` sees
// exactly what players see); this file only turns UiNodes into Phaser text boxes.
import type * as Phaser from "phaser";
import type { UiNode } from "@supanut9/game-forge-kit/core";

const FONT = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

interface Box { text: Phaser.GameObjects.Text; styleKey: string }

export class Hud {
  private boxes = new Map<string, Box>();

  constructor(private readonly scene: Phaser.Scene) {}

  draw(nodes: UiNode[]) {
    const seen = new Set<string>();
    for (const n of nodes) {
      seen.add(n.id);
      const fontPx = n.fontPx ?? 16;
      const styleKey = `${fontPx}|${n.fg ?? ""}|${n.bg ?? ""}|${n.w}x${n.h}`;
      let box = this.boxes.get(n.id);
      if (!box || box.styleKey !== styleKey) {
        box?.text.destroy();
        const padY = Math.max(0, Math.floor((n.h - fontPx * 1.2) / 2));
        const text = this.scene.add.text(n.x, n.y, n.text ?? "", {
          fontFamily: FONT,
          fontSize: `${fontPx}px`,
          color: n.fg ?? "#ffffff",
          backgroundColor: n.bg,
          padding: { x: 6, y: padY },
          fixedWidth: n.w,
          fixedHeight: n.h,
        });
        text.setDepth(1000).setScrollFactor(0).setName(n.id);
        box = { text, styleKey };
        this.boxes.set(n.id, box);
      }
      if (box.text.text !== (n.text ?? "")) box.text.setText(n.text ?? "");
      if (box.text.x !== n.x || box.text.y !== n.y) box.text.setPosition(n.x, n.y);
    }
    for (const [id, box] of this.boxes) {
      if (!seen.has(id)) {
        box.text.destroy();
        this.boxes.delete(id);
      }
    }
  }
}
