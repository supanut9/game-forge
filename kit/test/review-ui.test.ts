import { describe, expect, test } from "bun:test";
import type { UiNode } from "../src/core/types.ts";
import { checkUi, contrastRatio, estimateOverflow, pseudoLocalize } from "../src/checks/ui-check.ts";

const status = (r: ReturnType<typeof checkUi>, name: string) => r.checks.find((c) => c.name === name)!.status;

describe("ui-check", () => {
  test("WCAG contrast ratio", () => {
    expect(contrastRatio("#000", "#fff")!).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#ffffff")!).toBeCloseTo(4.48, 2);
    expect(contrastRatio("#fff", "#fff")!).toBeCloseTo(1, 5);
  });

  test("overflow estimate: single line vs wrapping", () => {
    // 10 chars × 16px × 0.55 = 88px
    expect(estimateOverflow("Start game", 90, 20, 16).overflow).toBe(false);
    expect(estimateOverflow("Start game", 80, 20, 16).overflow).toBe(true);
    // two lines fit when h allows (2 × 19.2px)
    expect(estimateOverflow("Start game", 50, 40, 16).overflow).toBe(false);
    expect(pseudoLocalize("Start game").length).toBeGreaterThanOrEqual(13);
  });

  test("a clean screen set passes", () => {
    const nodes: UiNode[] = [
      { id: "title", text: "Ember", x: 0, y: 0, w: 200, h: 40, fontPx: 24, fg: "#ffffff", bg: "#1b2030", screen: "menu" },
      { id: "play", text: "Play", x: 0, y: 50, w: 120, h: 30, fontPx: 16, fg: "#000000", bg: "#ffd166", screen: "menu", links: ["game"] },
      { id: "back", text: "Menu", x: 0, y: 0, w: 120, h: 30, fontPx: 16, fg: "#ffffff", bg: "#000000", screen: "game", links: ["menu"] },
    ];
    const r = checkUi(nodes);
    expect(r.issues).toEqual([]);
    expect(r.ok).toBe(true);
  });

  test("catches overflow, contrast, tiny text, pseudo-loc, broken and unreachable screens", () => {
    const nodes: UiNode[] = [
      { id: "play", text: "Play", x: 0, y: 0, w: 40, h: 20, fontPx: 16, fg: "#ffffff", bg: "#000000", screen: "menu", links: ["game", "shop"] },
      { id: "long", text: "Continue your adventure", x: 0, y: 0, w: 60, h: 18, fontPx: 16, screen: "menu" },
      { id: "grey", text: "Hint", x: 0, y: 0, w: 200, h: 20, fontPx: 16, fg: "#888888", bg: "#999999", screen: "menu" },
      { id: "tiny", text: "v1", x: 0, y: 0, w: 100, h: 20, fontPx: 6, screen: "game" },
      { id: "secret", text: "Credits", x: 0, y: 0, w: 200, h: 20, screen: "credits" },
    ];
    const r = checkUi(nodes, { startScreen: "menu" });
    expect(status(r, "Text overflow")).toBe("fail");
    expect(status(r, "Contrast")).toBe("fail");
    expect(status(r, "Minimum text size")).toBe("fail");
    expect(status(r, "Pseudo-localization")).toBe("fail"); // "Play" fits 40px, "Play~~" does not
    expect(status(r, "Flow links")).toBe("fail");
    expect(status(r, "Screens reachable")).toBe("fail");
    expect(r.issues.find((i) => i.rule === "unreachable")!.screen).toBe("credits");
  });

  test("Thai combining marks don't count toward width", () => {
    // "ที่นี่" = 6 code points, 2 base glyphs + marks → narrow
    expect(estimateOverflow("ที่นี่", 20, 20, 16).overflow).toBe(false);
  });
});
