/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { assertNoShadowLeakage, ASSESSMENT_RESPONSE_FORBIDDEN_COLUMNS } from "@shared/assessment/invariants";
import { FIXED_FORM_ITEMS } from "@shared/assessment/fixedForm";

describe("assessment invariants", () => {
  it("Invariant A rejects theta/shadow leakage", () => {
    expect(() => assertNoShadowLeakage({ supportLevel: 2 })).not.toThrow();
    expect(() => assertNoShadowLeakage({ theta: 0.1 })).toThrow(/Invariant A/);
    expect(() => assertNoShadowLeakage({ shadowSupportLevel: 1 })).toThrow(/Invariant A/);
    expect(() => assertNoShadowLeakage({ cutpoint_version: "x" })).toThrow(/Invariant A/);
  });

  it("Invariant B forbidden column list includes child_id", () => {
    expect(ASSESSMENT_RESPONSE_FORBIDDEN_COLUMNS).toContain("child_id");
  });

  it("catalog item codes are stable", () => {
    expect(FIXED_FORM_ITEMS.map((i) => i.itemCode)).toContain("communication.01");
  });
});
