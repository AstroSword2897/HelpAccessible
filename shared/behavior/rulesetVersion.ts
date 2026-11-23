/**
 * C-2 F6: the version of the BLM rule set that produced a recommendation.
 *
 * Bump RULESET_VERSION whenever a rule changes (pattern → intervention rules, priorities, cooldowns,
 * contraindications, outcome-feedback constants, pattern thresholds), and record the new fingerprint below:
 * test/conformance/rulesetVersion.test.ts fails until both are done. The version is returned on every
 * recommendations response and is part of the pipeline cache key.
 */
export const RULESET_VERSION = "blm-ruleset-9";

/** Fingerprint of each released rule set (stableHash of the rule configuration; see the test). */
export const RULESET_FINGERPRINTS: Readonly<Record<string, string>> = {
  "blm-ruleset-1": "e4db8aa5deedb6e6",
  /** C-2: outcome feedback per intervention from the care plan; stalled steps back (+25) instead of escalating (-25). */
  "blm-ruleset-2": "8f90c666c6336972",
  /** M1-M3 (docs/behavior/BLM_MEASUREMENT_FIXES.md): loader trend window, sample sufficiency, SEVERITY_EASING needs 2 prior highs. */
  "blm-ruleset-3": "71c0e9baee0c813c",
  /** M4-M6: LOW_RECOVERY_RATE abstains without a Talk channel (and R1), Talk-use wording, calm break counted per opening. */
  "blm-ruleset-4": "71c0e9baee0c813c",
  /** M7-M9: descriptive A-B copy, engagement and tag copy, prompt-dependency wording guarded. */
  "blm-ruleset-5": "71c0e9baee0c813c",
  /** M10-M13: deterministic loop order, R2 reachable, suppression bookkeeping; final measurement-fix ruleset. */
  "blm-ruleset-6": "71c0e9baee0c813c",
  /**
   * Feedback consolidation package 2 (docs/behavior/FEEDBACK_LINEAGE.md): intervention status checks the care plan
   * first, so a completion outside the plan stays "new". Same rules and constants (same fingerprint); the bump marks the
   * output change and refreshes the cache key. Provisional number: #278 holds 7 and single-event support holds 8;
   * whichever walled PR merges later takes the next free number.
   */
  "blm-ruleset-9": "71c0e9baee0c813c",
};
