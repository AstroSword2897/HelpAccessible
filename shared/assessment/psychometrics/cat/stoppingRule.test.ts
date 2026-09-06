import { describe, expect, it } from "vitest";
import { evaluateStoppingRule, isTerminalStatus } from "./stoppingRule";

describe("stoppingRule", () => {
  it("continues below min items even with low SE", () => {
    expect(
      evaluateStoppingRule({ itemsAdministered: 3, standardError: 0.1, remainingItems: 50 }),
    ).toBe("continue");
  });

  it("stops when SE threshold met after min items", () => {
    expect(
      evaluateStoppingRule({ itemsAdministered: 10, standardError: 0.2, remainingItems: 50 }),
    ).toBe("stopped_se");
  });

  it("stops at max length", () => {
    expect(
      evaluateStoppingRule({ itemsAdministered: 40, standardError: 1, remainingItems: 50 }),
    ).toBe("stopped_max_items");
  });

  it("reports exhausted bank", () => {
    expect(
      evaluateStoppingRule({ itemsAdministered: 10, standardError: 0.5, remainingItems: 0 }),
    ).toBe("stopped_min_met_bank_exhausted");
    expect(
      evaluateStoppingRule({ itemsAdministered: 2, standardError: 0.5, remainingItems: 0 }),
    ).toBe("bank_exhausted_below_min");
  });

  it("isTerminalStatus", () => {
    expect(isTerminalStatus("continue")).toBe(false);
    expect(isTerminalStatus("stopped_se")).toBe(true);
  });
});
