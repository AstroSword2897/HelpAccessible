import { describe, expect, it } from "vitest";
import { replayCatOnFixedForm } from "./replayCatOnFixedForm";
import type { CatBankItem } from "./selectItem";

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
