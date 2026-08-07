import { describe, expect, it } from "vitest";
import { computeCI } from "./ci";
import { computeCS } from "./cs";
import { computeGR, exceedsMdc } from "./gr";
import { DEFAULT_SCORING_CONFIG } from "./types";

describe("computeCI / CS / GR", () => {
  it("CI insufficient without levels", () => {
    expect(computeCI([])).toMatchObject({ status: "insufficient_data" });
  });

  it("CI scales mean level", () => {
    expect(computeCI([5, 5])).toMatchObject({ status: "ok", value: 100 });
  });

  it("CS insufficient without pairs", () => {
    expect(computeCS([])).toMatchObject({ status: "insufficient_data" });
  });

  it("CS rewards agreement", () => {
    expect(computeCS([{ a: 80, b: 80 }])).toMatchObject({ status: "ok", value: 100 });
  });

  it("GR handles missing and MDC gate", () => {
    expect(computeGR(null, 3)).toMatchObject({ status: "insufficient_data" });
    const gr = computeGR(2, 4);
    expect(gr).toMatchObject({ status: "ok", value: 2 });
    expect(exceedsMdc(gr, { ...DEFAULT_SCORING_CONFIG, mdc: 5 })).toBe(false);
    expect(exceedsMdc(gr, { ...DEFAULT_SCORING_CONFIG, mdc: 1 })).toBe(true);
  });
});
