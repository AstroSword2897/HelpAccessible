/**
 * C-2 F6: the version of the BLM rule set that produced a recommendation.
 *
 * Bump RULESET_VERSION whenever a rule changes (pattern → intervention rules, priorities, cooldowns,
 * contraindications, outcome-feedback constants, pattern thresholds), and record the new fingerprint below:
 * test/conformance/rulesetVersion.test.ts fails until both are done. The version is returned on every
 * recommendations response and is part of the pipeline cache key.
 */
export const RULESET_VERSION = "blm-ruleset-2";

/** Fingerprint of each released rule set (stableHash of the rule configuration; see the test). */
export const RULESET_FINGERPRINTS: Readonly<Record<string, string>> = {
  "blm-ruleset-1": "e4db8aa5deedb6e6",
  /** C-2: outcome feedback per intervention from the care plan; stalled steps back (+25) instead of escalating (-25). */
  "blm-ruleset-2": "8f90c666c6336972",
};
