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

describe("signoffEnforced", () => {
  it.each([
    [{ AUXEL_ENV: "production" }, true],
    // SIGN-2 owner answer 2026-12-23: staging enforces like production.
    [{ AUXEL_ENV: "staging", NODE_ENV: "production" }, true],
    [{ AUXEL_ENV: "staging" }, true],
    [{ AUXEL_ENV: "development", NODE_ENV: "production" }, false],
    [{ NODE_ENV: "production" }, true],
    [{ NODE_ENV: "development" }, false],
    // E2E-010 / AUDIT-003: an unknown AUXEL_ENV fails closed, even when NODE_ENV says otherwise.
    [{ AUXEL_ENV: "prod", NODE_ENV: "production" }, true],
    [{ AUXEL_ENV: "Production ", NODE_ENV: "production" }, true],
    [{ AUXEL_ENV: "live" }, true],
    [{ AUXEL_ENV: "test", NODE_ENV: "production" }, false],
    [{ AUXEL_ENV: "  ", NODE_ENV: "production" }, true],
  ])("%o → %s", (env, expected) => {
    expect(signoffEnforced(env as NodeJS.ProcessEnv)).toBe(expected);
  });

  it("an unsigned pair is not eligible when AUXEL_ENV holds an unknown value", () => {
    const decision = withSignoff({ eligible: true, applied: true, reason: "ok" } as never, ["P→I"], {
      signed: new Set(),
      enforced: signoffEnforced({ AUXEL_ENV: "prod", NODE_ENV: "production" } as NodeJS.ProcessEnv),
    });
    expect(decision).toMatchObject({ eligible: false, applied: false, reason: "unsigned_rule" });
  });
});

describe("owner switch BLM_SHOW_UNSIGNED_IN_PRODUCTION (2026-12-08)", () => {
  it.each([
    [{ NODE_ENV: "production", BLM_SHOW_UNSIGNED_IN_PRODUCTION: "1" }, false],
    [{ AUXEL_ENV: "production", BLM_SHOW_UNSIGNED_IN_PRODUCTION: "1" }, false],
    [{ AUXEL_ENV: "production", BLM_SHOW_UNSIGNED_IN_PRODUCTION: " 1 " }, false],
    // Anything but 1 leaves the gate enforcing: a typo fails closed.
    [{ AUXEL_ENV: "production", BLM_SHOW_UNSIGNED_IN_PRODUCTION: "true" }, true],
    [{ AUXEL_ENV: "production", BLM_SHOW_UNSIGNED_IN_PRODUCTION: "yes" }, true],
    [{ AUXEL_ENV: "production", BLM_SHOW_UNSIGNED_IN_PRODUCTION: "0" }, true],
    [{ AUXEL_ENV: "production", BLM_SHOW_UNSIGNED_IN_PRODUCTION: "" }, true],
    [{ AUXEL_ENV: "production", BLM_SHOW_UNSIGNED_IN_PRODUCTION: "11" }, true],
    [{ AUXEL_ENV: "production" }, true],
    // Outside production nothing changes: unsigned pairs are already labelled there.
    [{ AUXEL_ENV: "staging", BLM_SHOW_UNSIGNED_IN_PRODUCTION: "1" }, false],
  ])("%o → enforced %s", (env, expected) => {
    expect(signoffEnforced(env as NodeJS.ProcessEnv)).toBe(expected);
  });

  it("with the switch on, production shows an unsigned pair labelled unsigned_rule, still eligible", () => {
    const out = withSignoff(decision(), ["A_B_HIGH_CORRELATION→PREPARE_QUIET_SPACE"], {
      signed: new Set(),
      enforced: signoffEnforced({ NODE_ENV: "production", BLM_SHOW_UNSIGNED_IN_PRODUCTION: "1" } as NodeJS.ProcessEnv),
    });
    expect(out).toMatchObject({ eligible: true, reason: "unsigned_rule" });
  });

  it("the switch never turns another refusal into an eligible idea", () => {
    const out = withSignoff(decision({ eligible: false, reason: "halt_active" }), ["A_B_HIGH_CORRELATION→PREPARE_QUIET_SPACE"], {
      signed: new Set(),
      enforced: signoffEnforced({ NODE_ENV: "production", BLM_SHOW_UNSIGNED_IN_PRODUCTION: "1" } as NodeJS.ProcessEnv),
    });
    expect(out).toMatchObject({ eligible: false, reason: "halt_active" });
  });
});

describe("withSignoff", () => {
  const signed = new Set([PAIR]);

  it("production: refuses an unsigned pair with reason unsigned_rule and never applies it", () => {
    const out = withSignoff(decision(), ["A_B_HIGH_CORRELATION→PREPARE_QUIET_SPACE"], { signed, enforced: true });
    expect(out).toMatchObject({ eligible: false, applied: false, reason: "unsigned_rule" });
  });

  it("production: a signed pair passes unchanged", () => {
    expect(withSignoff(decision(), [PAIR], { signed, enforced: true })).toEqual(decision());
  });

  it("not enforced (development, test): an unsigned pair stays eligible and is labelled unsigned_rule", () => {
    expect(withSignoff(decision(), ["X→Y"], { signed, enforced: false })).toMatchObject({ eligible: true, reason: "unsigned_rule" });
  });

  it("not enforced: a decision the gate already refused keeps the gate's reason", () => {
    const refused = decision({ eligible: false, reason: "halt_active" });
    expect(withSignoff(refused, ["X→Y"], { signed, enforced: false })).toEqual(refused);
  });

  it("no rule ids (not a BLM recommendation) passes unchanged", () => {
    expect(withSignoff(decision(), [], { signed, enforced: true })).toEqual(decision());
  });
});

// SIGN-2 (owner, 2026-12-22): "Every triggering rule must be signed. If even one rule remains unsigned, reject the idea."
describe("withSignoff with every triggering rule of a merged idea (SIGN-2)", () => {
  const SECOND = "A_B_HIGH_CORRELATION_ESCALATING→PRE_TRANSITION_VISUAL_SCHEDULE";

  it("production: passes unchanged only when every triggering rule is signed", () => {
    const signed = new Set([PAIR, SECOND]);
    expect(withSignoff(decision(), [PAIR, SECOND], { signed, enforced: true })).toEqual(decision());
  });

  it("production: one unsigned rule refuses the idea as unsigned_rule, wherever it is in the list", () => {
    const signed = new Set([PAIR]);
    for (const ruleIds of [[PAIR, SECOND], [SECOND, PAIR]]) {
      expect(withSignoff(decision(), ruleIds, { signed, enforced: true })).toMatchObject({
        eligible: false,
        applied: false,
        reason: "unsigned_rule",
      });
    }
  });

  it("not enforced (development, test): one unsigned rule keeps the idea usable, labelled unsigned_rule", () => {
    const out = withSignoff(decision(), [PAIR, SECOND], { signed: new Set([PAIR]), enforced: false });
    expect(out).toMatchObject({ eligible: true, reason: "unsigned_rule" });
  });
});
