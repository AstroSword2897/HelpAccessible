/**
 * Plan 2.1 (A-12): BCBA sign-off of pattern→intervention pairs (not required for now; see below).
 *
 * The sign-offs live in release/blm-signoffs.json (owner-only), bundled into the server build. A sign-off counts
 * only for the rule-set version it names and only at strength Strong or Moderate. The pair key is the BLM rule id,
 * `${patternId}→${interventionId}` (interventionRules.ts), the same key the trace and care-plan items carry.
 *
 * Owner decision 2026-12-24: for now no signature is needed. An unsigned pair stays eligible everywhere with reason
 * `unsigned_rule`, so the card labels it "Not yet checked by a behavior specialist". With BLM_REQUIRE_SIGNOFF=1,
 * production refuses an unsigned pair again (neither shown as actionable nor applied).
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
const NON_PRODUCTION_ENVIRONMENTS = new Set(["development", "test", "staging", "local"]);
let unknownEnvironmentLogged = false;

/**
 * Sign-off is enforced only when the owner sets BLM_REQUIRE_SIGNOFF=1 (exact value, spaces ignored), and then only in
 * production. With it set, an AUXEL_ENV that is neither "production" nor a known non-production name (a typo such as
 * "prod") enforces (E2E-010 / AUDIT-003). Without AUXEL_ENV, NODE_ENV decides.
 */
export function signoffEnforced(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.BLM_REQUIRE_SIGNOFF?.trim() !== "1") return false;
  const enforced = environmentEnforcesSignoff(env);
  if (enforced && !requiredLogged) {
    requiredLogged = true;
    logger.info({ event_type: "blm_signoff_required" }, "BLM_REQUIRE_SIGNOFF=1: unsigned suggestions are refused in production");
  }
  return enforced;
}

let requiredLogged = false;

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
 * The gate's decision with sign-off applied for `ruleId`. A signed pair (or no rule id: not a BLM recommendation)
 * passes unchanged.
 */
export function withSignoff(
  decision: InstructionalSafetyDecision,
  ruleId: string | undefined,
  options: { signed?: ReadonlySet<string>; enforced?: boolean } = {},
): InstructionalSafetyDecision {
  const signed = options.signed ?? SIGNED_FOR_CURRENT_VERSION;
  if (!ruleId || signed.has(ruleId)) return decision;
  if (options.enforced ?? signoffEnforced()) {
    return { ...decision, eligible: false, applied: false, reason: "unsigned_rule" };
  }
  return decision.eligible ? { ...decision, reason: "unsigned_rule" } : decision;
}
