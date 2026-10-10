import { describe, expect, it } from "vitest";
import { applyResponse, createCatSession, nextItem, sessionEstimate } from "./catSession";
import type { CatBankItem } from "./selectItem";
import { estimateRaschTheta } from "../estimateRaschTheta";

const item = (n: number, domain = "social"): CatBankItem => ({
  itemCode: `${domain}.${String(n).padStart(2, "0")}`,
  domain,
  difficultyB: (n - 2) * 0.5,
  stepThresholds: [-0.5, 0.5],
});
const SMALL_BANK = [item(1), item(2), item(3, "communication")];

describe("CAT session (TEST-6)", () => {
  it("starts with nothing administered and status continue", () => {
    const session = createCatSession(SMALL_BANK, { rng: () => 0 });
    expect(session).toMatchObject({ status: "continue", administered: [], responses: [] });
    expect(nextItem(session)).not.toBeNull();
  });

  it("records a response without changing the previous session", () => {
    const start = createCatSession(SMALL_BANK, { rng: () => 0 });
    const chosen = nextItem(start)!;

    const after = applyResponse(start, chosen, 3);

    expect(after.administered.map((i) => i.itemCode)).toEqual([chosen.itemCode]);
    expect(after.responses).toEqual([{ difficultyB: chosen.difficultyB, stepThresholds: chosen.stepThresholds, response: 3 }]);
    expect(after.domainCounts.get(chosen.domain)).toBe(1);
    expect(after.posterior.theta).toBeGreaterThan(start.posterior.theta);
    expect(start.administered).toEqual([]);
    expect(start.responses).toEqual([]);
    expect(start.domainCounts.size).toBe(0);
  });

  it("ends below the minimum when the bank runs out, then stops changing", () => {
    let session = createCatSession(SMALL_BANK, { rng: () => 0 });
    for (const response of [2, 3, 1] as const) session = applyResponse(session, nextItem(session)!, response);

    expect(session.status).toBe("bank_exhausted_below_min");
    expect(nextItem(session)).toBeNull();
    expect(applyResponse(session, SMALL_BANK[0], 3)).toBe(session);
  });

  it("estimates theta from the session's responses", () => {
    let session = createCatSession(SMALL_BANK, { rng: () => 0 });
    session = applyResponse(session, nextItem(session)!, 3);
    session = applyResponse(session, nextItem(session)!, 2);

    expect(sessionEstimate(session)).toEqual(estimateRaschTheta(session.responses.map((r) => ({ ...r, provisional: undefined }))));
  });
});
