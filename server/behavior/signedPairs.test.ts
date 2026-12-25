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

  // D-11 (A-12 audit F3): a revocation written as a field used to be stripped, leaving the pair signed. Any field the
  // schema does not know makes the file invalid, so the loader counts nothing as signed (fail closed).
  it.each([{ revoked: true }, { revokedOn: "2026-11-01" }, { status: "retired" }])("an unknown field fails closed: %o", (extra) => {
    expect(() => signedRuleIds({ version: 1, signoffs: [{ ...entry(), ...extra }] }, "blm-ruleset-2")).toThrow();
  });
});

describe("signoffEnforced: not required by default (owner, 2026-12-24)", () => {
  it.each([
    [{ AUXEL_ENV: "production" }],
    [{ NODE_ENV: "production" }],
    [{ AUXEL_ENV: "prod", NODE_ENV: "production" }],
    [{ AUXEL_ENV: "staging" }],
    [{ NODE_ENV: "development" }],
    // Only the exact value 1 (spaces ignored) requires sign-off.
    [{ AUXEL_ENV: "production", BLM_REQUIRE_SIGNOFF: "true" }],
    [{ AUXEL_ENV: "production", BLM_REQUIRE_SIGNOFF: "0" }],
    [{ AUXEL_ENV: "production", BLM_REQUIRE_SIGNOFF: "" }],
    [{ AUXEL_ENV: "production", BLM_REQUIRE_SIGNOFF: "11" }],
  ])("%o → not enforced", (env) => {
    expect(signoffEnforced(env as NodeJS.ProcessEnv)).toBe(false);
  });

  it("production with no signature: an unsigned pair stays eligible, labelled unsigned_rule", () => {
    const out = withSignoff(decision(), "A_B_HIGH_CORRELATION→PREPARE_QUIET_SPACE", {
      signed: new Set(),
      enforced: signoffEnforced({ AUXEL_ENV: "production" } as NodeJS.ProcessEnv),
    });
    expect(out).toMatchObject({ eligible: true, reason: "unsigned_rule" });
  });

  it("not requiring sign-off never turns another refusal into an eligible idea", () => {
    const out = withSignoff(decision({ eligible: false, reason: "halt_active" }), "A_B_HIGH_CORRELATION→PREPARE_QUIET_SPACE", {
      signed: new Set(),
      enforced: signoffEnforced({ AUXEL_ENV: "production" } as NodeJS.ProcessEnv),
    });
    expect(out).toMatchObject({ eligible: false, reason: "halt_active" });
  });
});

describe("BLM_REQUIRE_SIGNOFF=1 turns enforcement back on, in production only", () => {
  const req = (env: Record<string, string>) => ({ BLM_REQUIRE_SIGNOFF: "1", ...env });
  it.each([
    [req({ AUXEL_ENV: "production" }), true],
    [{ AUXEL_ENV: "production", BLM_REQUIRE_SIGNOFF: " 1 " }, true],
    [req({ AUXEL_ENV: "staging", NODE_ENV: "production" }), false],
    [req({ NODE_ENV: "production" }), true],
    [req({ NODE_ENV: "development" }), false],
    // E2E-010 / AUDIT-003: with sign-off required, an unknown AUXEL_ENV fails closed.
    [req({ AUXEL_ENV: "prod", NODE_ENV: "production" }), true],
    [req({ AUXEL_ENV: "Production ", NODE_ENV: "production" }), true],
    [req({ AUXEL_ENV: "live" }), true],
    [req({ AUXEL_ENV: "test", NODE_ENV: "production" }), false],
    [req({ AUXEL_ENV: "  ", NODE_ENV: "production" }), true],
  ])("%o → %s", (env, expected) => {
    expect(signoffEnforced(env as NodeJS.ProcessEnv)).toBe(expected);
  });

  it("an unsigned pair is not eligible when sign-off is required and AUXEL_ENV holds an unknown value", () => {
    const out = withSignoff({ eligible: true, applied: true, reason: "ok" } as never, "P→I", {
      signed: new Set(),
      enforced: signoffEnforced(req({ AUXEL_ENV: "prod", NODE_ENV: "production" }) as NodeJS.ProcessEnv),
    });
    expect(out).toMatchObject({ eligible: false, applied: false, reason: "unsigned_rule" });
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
