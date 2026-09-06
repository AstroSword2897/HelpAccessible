import { describe, expect, it } from "vitest";
import { createPriorPosterior } from "./posterior";
import { selectItem, expectedPosteriorInformation, type CatBankItem } from "./selectItem";
import { evaluateStoppingRule } from "./stoppingRule";

const bank: CatBankItem[] = [
  { itemCode: "a.01", domain: "a", difficultyB: -1, stepThresholds: [-0.5, 0.5] },
  { itemCode: "a.02", domain: "a", difficultyB: 0, stepThresholds: [-0.5, 0.5] },
  { itemCode: "b.01", domain: "b", difficultyB: 1, stepThresholds: [-0.5, 0.5] },
  { itemCode: "b.02", domain: "b", difficultyB: 0.5, stepThresholds: [-0.5, 0.5] },
];

describe("selectItem", () => {
  it("excludes administered and is deterministic with rng=0 topK=1", () => {
    const posterior = createPriorPosterior();
    const administered = new Set(["a.01"]);
    const domainCounts = new Map<string, number>();
    const first = selectItem(posterior, bank, administered, domainCounts, {
      topK: 1,
      rng: () => 0,
    });
    const second = selectItem(posterior, bank, administered, domainCounts, {
      topK: 1,
      rng: () => 0,
    });
    expect(first?.itemCode).toBeDefined();
    expect(first?.itemCode).not.toBe("a.01");
    expect(first).toEqual(second);
  });

  it("prefers under-covered domains when minPerDomain set", () => {
    const posterior = createPriorPosterior();
    const administered = new Set<string>();
    const domainCounts = new Map([["a", 2]]);
    const pick = selectItem(posterior, bank, administered, domainCounts, {
      minPerDomain: 1,
      topK: 1,
      rng: () => 0,
    });
    expect(pick?.domain).toBe("b");
  });

  it("EPI is finite and non-negative", () => {
    const posterior = createPriorPosterior();
    for (const it of bank) {
      const epi = expectedPosteriorInformation(posterior, it);
      expect(Number.isFinite(epi)).toBe(true);
      expect(epi).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("stoppingRule", () => {
  it("continues below min items even if SE low", () => {
    expect(
      evaluateStoppingRule({
        itemsAdministered: 5,
        standardError: 0.1,
        remainingItems: 10,
      }),
    ).toBe("continue");
  });

  it("stops on SE after min items", () => {
    expect(
      evaluateStoppingRule({
        itemsAdministered: 8,
        standardError: 0.35,
        remainingItems: 10,
      }),
    ).toBe("stopped_se");
  });

  it("stops at max items", () => {
    expect(
      evaluateStoppingRule({
        itemsAdministered: 40,
        standardError: 1,
        remainingItems: 5,
      }),
    ).toBe("stopped_max_items");
  });

  it("flags bank exhausted", () => {
    expect(
      evaluateStoppingRule({
        itemsAdministered: 10,
        standardError: 1,
        remainingItems: 0,
      }),
    ).toBe("stopped_min_met_bank_exhausted");
    expect(
      evaluateStoppingRule({
        itemsAdministered: 3,
        standardError: 1,
        remainingItems: 0,
      }),
    ).toBe("bank_exhausted_below_min");
  });
});
