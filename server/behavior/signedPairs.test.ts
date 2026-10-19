/** @vitest-environment node */
/** Plan 2.1 (A-12): only BCBA-signed pattern→intervention pairs are switched on in production. */
import { describe, expect, it } from "vitest";
import type { InstructionalSafetyDecision } from "@shared/instructional-safety";
import { signedRuleIds, signoffEnforced, withSignoff } from "./signedPairs";

const decision = (over: Partial<InstructionalSafetyDecision> = {}) =>
  ({ actionId: "PRE_TRANSITION_VISUAL_SCHEDULE", eligible: true, applied: false, reason: "approved", ...over }) as InstructionalSafetyDecision;

const entry = (over: Record<string, unknown> = {}) => ({
  patternId: "A_B_HIGH_CORRELATION",
  interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
  strength: "Strong",
  signedBy: "Example BCBA",
  signedOn: "2026-10-17",
  rulesetVersion: "blm-ruleset-2",
  ...over,
});
const PAIR = "A_B_HIGH_CORRELATION→PRE_TRANSITION_VISUAL_SCHEDULE";

describe("signedRuleIds", () => {
  it("counts a sign-off only for the rule-set version it names", () => {
    const file = { version: 1, signoffs: [entry(), entry({ interventionId: "PREPARE_QUIET_SPACE", rulesetVersion: "blm-ruleset-1" })] };
    expect([...signedRuleIds(file, "blm-ruleset-2")]).toEqual([PAIR]);
  });

  it.each([{ strength: "Emerging" }, { signedBy: "" }, { signedOn: "17/10/2026" }])("rejects an invalid sign-off: %o", (bad) => {
    expect(() => signedRuleIds({ version: 1, signoffs: [entry(bad)] }, "blm-ruleset-2")).toThrow();
  });
});

describe("signoffEnforced", () => {
  it.each([
    [{ AUXEL_ENV: "production" }, true],
    [{ AUXEL_ENV: "staging", NODE_ENV: "production" }, false],
    [{ NODE_ENV: "production" }, true],
    [{ NODE_ENV: "development" }, false],
  ])("%o → %s", (env, expected) => {
    expect(signoffEnforced(env as NodeJS.ProcessEnv)).toBe(expected);
  });
});

describe("withSignoff", () => {
  const signed = new Set([PAIR]);

  it("production: refuses an unsigned pair with reason unsigned_rule and never applies it", () => {
    const out = withSignoff(decision(), "A_B_HIGH_CORRELATION→PREPARE_QUIET_SPACE", { signed, enforced: true });
    expect(out).toMatchObject({ eligible: false, applied: false, reason: "unsigned_rule" });
  });

  it("production: a signed pair passes unchanged", () => {
    expect(withSignoff(decision(), PAIR, { signed, enforced: true })).toEqual(decision());
  });

  it("staging: an unsigned pair stays eligible and is labelled unsigned_rule", () => {
    expect(withSignoff(decision(), "X→Y", { signed, enforced: false })).toMatchObject({ eligible: true, reason: "unsigned_rule" });
  });

  it("staging: a decision the gate already refused keeps the gate's reason", () => {
    const refused = decision({ eligible: false, reason: "halt_active" });
    expect(withSignoff(refused, "X→Y", { signed, enforced: false })).toEqual(refused);
  });

  it("no rule id (not a BLM recommendation) passes unchanged", () => {
    expect(withSignoff(decision(), undefined, { signed, enforced: true })).toEqual(decision());
  });
});
