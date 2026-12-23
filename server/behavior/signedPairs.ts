/**
 * Plan 2.1 (A-12): only BCBA-signed pattern→intervention pairs are switched on in production.
 *
 * The sign-offs live in release/blm-signoffs.json (owner-only), bundled into the server build. A sign-off counts
 * only for the rule-set version it names and only at strength Strong or Moderate. The pair key is the BLM rule id,
 * `${patternId}→${interventionId}` (interventionRules.ts), the same key the trace and care-plan items carry.
 *
 * Production and staging (SIGN-2, 2026-12-23): an unsigned pair is refused by the gate (reason `unsigned_rule`), so it is neither shown as
 * actionable nor applied, unless the owner sets BLM_SHOW_UNSIGNED_IN_PRODUCTION=1 (then it is labelled, as below). Elsewhere it stays eligible with reason `unsigned_rule`, so development and tests keep
 * working and the card can label it a draft.
 */
import { z } from "zod";
import type { InstructionalSafetyDecision } from "@shared/instructional-safety";
import { RULESET_VERSION } from "@shared/behavior/rulesetVersion";
import signoffFile from "../../release/blm-signoffs.json";
import { logger } from "../log";

export const signoffSchema = z.object({
  version: z.literal(1),
  signoffs: z.array(
    z.object({
      patternId: z.string().min(1),
      interventionId: z.string().min(1),
      strength: z.enum(["Strong", "Moderate"]),
      signedBy: z.string().min(1),
      signedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      rulesetVersion: z.string().min(1),
    }).strict(), // D-11: an unknown field (e.g. "revoked") makes the file invalid, so nothing counts as signed.
  ),
});

export type SignoffFile = z.infer<typeof signoffSchema>;

/** Rule ids signed for `rulesetVersion`. Throws on a malformed file (the loader below decides what that means). */
export function signedRuleIds(file: unknown, rulesetVersion: string): ReadonlySet<string> {
  const parsed = signoffSchema.parse(file);
  return new Set(
    parsed.signoffs.filter((s) => s.rulesetVersion === rulesetVersion).map((s) => `${s.patternId}→${s.interventionId}`),
  );
}

/**
 * A malformed sign-off file must not take the server (and Talk) down. It fails closed for recommendations only:
 * nothing counts as signed, so production shows no BLM recommendations, and the error is logged.
 */
function loadSignedForCurrentVersion(): ReadonlySet<string> {
  try {
    return signedRuleIds(signoffFile, RULESET_VERSION);
  } catch (err) {
    logger.error(
      { err: err instanceof Error ? err.message : String(err), event_type: "blm_signoffs_invalid" },
      "release/blm-signoffs.json is invalid: no BLM pair counts as signed",
    );
    return new Set();
  }
}

const SIGNED_FOR_CURRENT_VERSION = loadSignedForCurrentVersion();

/** AUXEL_ENV values that label unsigned pairs instead of refusing them. Anything else set in AUXEL_ENV enforces. */
// SIGN-2 owner answer 2026-12-23: staging refuses unsigned ideas as production does, so it is not listed here.
const NON_PRODUCTION_ENVIRONMENTS = new Set(["development", "test", "local"]);
let unknownEnvironmentLogged = false;

/**
 * Production and staging enforce sign-off; development, test and local label instead. Fails closed (E2E-010 / AUDIT-003): an
 * AUXEL_ENV that is neither "production" nor a known non-production name (a typo such as "prod") enforces, because a
 * mistaken value must never show unsigned pairs to real families. Without AUXEL_ENV, NODE_ENV decides.
 */
export function signoffEnforced(env: NodeJS.ProcessEnv = process.env): boolean {
  const enforced = environmentEnforcesSignoff(env);
  if (!enforced || !showUnsignedSwitchOn(env)) return enforced;
  if (!overrideLogged) {
    overrideLogged = true;
    logger.warn(
      { event_type: "blm_signoff_override" },
      "BLM_SHOW_UNSIGNED_IN_PRODUCTION=1: unsigned suggestions are shown in production, labelled as not yet checked",
    );
  }
  return false;
}

/**
 * Owner switch (docs/backlog/SIGN-1-signed-pairs.md, 2026-12-08): where sign-off is enforced, unsigned pairs are labelled instead of refused.
 * Only the value "1" turns it on, so a typo leaves the gate enforcing.
 */
function showUnsignedSwitchOn(env: NodeJS.ProcessEnv): boolean {
  return env.BLM_SHOW_UNSIGNED_IN_PRODUCTION?.trim() === "1";
}

let overrideLogged = false;

function environmentEnforcesSignoff(env: NodeJS.ProcessEnv): boolean {
  const auxel = env.AUXEL_ENV?.trim().toLowerCase();
  if (!auxel) return env.NODE_ENV === "production";
  if (auxel === "production") return true;
  if (NON_PRODUCTION_ENVIRONMENTS.has(auxel)) return false;
  if (!unknownEnvironmentLogged) {
    unknownEnvironmentLogged = true;
    logger.warn({ event_type: "blm_signoff_unknown_environment" }, "AUXEL_ENV is not a known environment name: BLM sign-off is enforced");
  }
  return true;
}

/**
 * The gate's decision with sign-off applied for every rule that triggered the idea (SIGN-2: one unsigned rule makes the
 * whole idea unsigned). All rules signed, or no rule ids (not a BLM recommendation), passes unchanged.
 */
export function withSignoff(
  decision: InstructionalSafetyDecision,
  ruleIds: readonly string[],
  options: { signed?: ReadonlySet<string>; enforced?: boolean } = {},
): InstructionalSafetyDecision {
  const signed = options.signed ?? SIGNED_FOR_CURRENT_VERSION;
  if (ruleIds.every((ruleId) => signed.has(ruleId))) return decision;
  if (options.enforced ?? signoffEnforced()) {
    return { ...decision, eligible: false, applied: false, reason: "unsigned_rule" };
  }
  return decision.eligible ? { ...decision, reason: "unsigned_rule" } : decision;
}
// Task (PR #312): BLM_SHOW_UNSIGNED_IN_PRODUCTION=1 lets production show unsigned suggestions, labelled.
