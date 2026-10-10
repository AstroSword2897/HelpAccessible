import { describe, expect, it } from "vitest";
import { replayCatOnFixedForm } from "./replayCatOnFixedForm";
import type { CatBankItem } from "./selectItem";
import { estimateRaschTheta } from "../estimateRaschTheta";
import { applyResponse, createCatSession, nextItem } from "./catSession";

const bank = (n: number): CatBankItem[] =>
  Array.from({ length: n }, (_, i) => ({
    itemCode: `${i % 2 ? "social" : "communication"}.${String(i + 1).padStart(2, "0")}`,
    domain: i % 2 ? "social" : "communication",
    difficultyB: (i - n / 2) * 0.3,
    stepThresholds: [-0.5, 0.5] as const,
  }));
const allRecorded = (items: CatBankItem[], response = 2) =>
  Object.fromEntries(items.map((it) => [it.itemCode, response]));

describe("CAT replay on a fixed form (TEST-6)", () => {
  it("administers a full 9-item form and stops with the minimum met", () => {
    const items = bank(9);
    const result = replayCatOnFixedForm(items, allRecorded(items));
    expect(result.itemsAdministered).toBe(9);
    expect(new Set(result.administeredCodes)).toEqual(new Set(items.map((i) => i.itemCode)));
    expect(result.status).toBe("stopped_min_met_bank_exhausted");
  });

  it("estimates from each item's own recorded answer", () => {
    // Under Rasch/PCM the total score is sufficient for theta, so the answers are chosen to total
    // 21, not 18 (= nine 2s): replacing answers with a constant then changes the estimate.
    const items = bank(9);
    const recorded = Object.fromEntries(items.map((it, i) => [it.itemCode, i % 4 === 0 ? 1 : 3]));
    const result = replayCatOnFixedForm(items, recorded);

    const byCode = new Map(items.map((it) => [it.itemCode, it]));
    const intended = result.administeredCodes.map((code) => {
      const it = byCode.get(code)!;
      return { difficultyB: it.difficultyB, stepThresholds: it.stepThresholds, response: recorded[code]!, provisional: undefined };
    });
    expect(result.finalEstimate).toEqual(estimateRaschTheta(intended));
    // Guard that the fixture can tell the difference: all-2 answers give a different estimate.
    expect(result.finalEstimate.theta).not.toBeCloseTo(replayCatOnFixedForm(items, allRecorded(items)).finalEstimate.theta, 3);
  });

  it("selects items in the order the intended answers lead to", () => {
    // Swapping answers between items keeps the total score (and so theta) the same, but changes
    // the interim posterior and therefore which item comes next. Compare with a reference run of
    // the same session API that feeds each item its own recorded answer.
    const items = bank(9);
    const recorded: Record<string, number> = Object.fromEntries(items.map((it, i) => [it.itemCode, i % 4 === 0 ? 1 : 3]));
    let reference = createCatSession(items, { topK: 1, rng: () => 0 });
    for (let item = nextItem(reference); item; item = nextItem(reference)) {
      reference = applyResponse(reference, item, recorded[item.itemCode] as 1 | 2 | 3);
    }
    expect(replayCatOnFixedForm(items, recorded).administeredCodes).toEqual(reference.administered.map((i) => i.itemCode));
  });

  it("ends below the minimum on a 3-item form", () => {
    const items = bank(3);
    const result = replayCatOnFixedForm(items, allRecorded(items));
    expect(result).toMatchObject({ itemsAdministered: 3, status: "bank_exhausted_below_min" });
  });

  it("reports a missing answer the same way as a too-small bank (current behaviour, TO CONFIRM)", () => {
    // docs/backlog/TEST-psychometrics-coverage.md: the two can't be told apart in estimatorStatus.
    const items = bank(9);
    const result = replayCatOnFixedForm(items, {});
    expect(result).toMatchObject({ itemsAdministered: 0, status: "bank_exhausted_below_min" });
  });
});
