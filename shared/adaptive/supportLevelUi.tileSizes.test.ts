import { describe, expect, it } from "vitest";
import { supportLevelUi } from "./supportLevelUi";

// V1-10 (docs/backlog/V1-10-tile-icons-scale.md): icons, pictures and labels grow with the help level.
describe("supportLevelUi tile icon and label sizes", () => {
  const [l1, l2, l3] = [1, 2, 3].map((level) => supportLevelUi(level));

  it("gives each level its own share of the tile, minimum and maximum", () => {
    expect(l1.tileIcon).toEqual({ shareCqi: 30, minRem: 2.25, maxRem: 3.5 });
    expect(l2.tileIcon).toEqual({ shareCqi: 34, minRem: 2.5, maxRem: 4.25 });
    expect(l3.tileIcon).toEqual({ shareCqi: 40, minRem: 3, maxRem: 5.5 });
    expect(l1.tileLabel).toEqual({ shareCqi: 7, minRem: 0.875, maxRem: 1 });
    expect(l2.tileLabel).toEqual({ shareCqi: 7.5, minRem: 0.9375, maxRem: 1.125 });
    expect(l3.tileLabel).toEqual({ shareCqi: 8, minRem: 1, maxRem: 1.375 });
  });

  it("never makes a higher level smaller than the level below", () => {
    for (const key of ["tileIcon", "tileLabel"] as const) {
      for (const field of ["shareCqi", "minRem", "maxRem"] as const) {
        expect(l1[key][field]).toBeLessThan(l2[key][field]);
        expect(l2[key][field]).toBeLessThan(l3[key][field]);
      }
      for (const ui of [l1, l2, l3]) expect(ui[key].minRem).toBeLessThan(ui[key].maxRem);
    }
  });

  it("follows the effective level after live adaptation", () => {
    const calm = { interactionDensity: "medium" as const, singleFocus: false, transitionGate: false, communicationSuccessRate: 0.2, sessionLoadScore: 0.3, stabilityIndex: 0.6 };
    expect(supportLevelUi(2, calm).tileIcon).toEqual(l3.tileIcon);
  });
});
