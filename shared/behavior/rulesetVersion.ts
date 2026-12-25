/**
 * C-2 F6: the version of the BLM rule set that produced a recommendation.
 *
 * Bump RULESET_VERSION whenever a rule changes (pattern → intervention rules, priorities, cooldowns,
 * contraindications, outcome-feedback constants, pattern thresholds), and record the new fingerprint below:
 * test/conformance/rulesetVersion.test.ts fails until both are done. The version is returned on every
 * recommendations response and is part of the pipeline cache key.
 */
export const RULESET_VERSION = "blm-ruleset-11";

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
   * #278 measurement quality (docs/behavior/PR278_SPLIT_AND_MEASUREMENT.md): intervention-period analysis, abstain
   * only when the ABC history is cut off, no-ABC and tablet-cap warnings, prompt level unknown. Rules, thresholds and
   * outcome constants are unchanged (same fingerprint); the bump marks a change in output and refreshes the cache key.
   */
  "blm-ruleset-7": "71c0e9baee0c813c",
  /**
   * Feedback consolidation package 2 (docs/behavior/FEEDBACK_LINEAGE.md): intervention status checks the care plan
   * first, so a completion outside the plan stays "new". Same rules and constants (same fingerprint); the bump marks the
   * output change and refreshes the cache key. 7 is #278 (merged); 8 is reserved for single-event
   * support (split PR 4).
   */
  "blm-ruleset-9": "71c0e9baee0c813c",
  /**
   * Toolkit priority (docs/behavior/TOOLKIT_PRIORITY.md): one canonical importance per intervention, seeded from the
   * lowest legacy basePriority (provisional, unconfirmed); pattern-level basePriority removed; urgency, confidence and
   * outcome feedback only break ties. The fingerprint now also covers the toolkit priority numbers.
   */
  "blm-ruleset-10": "89124057b87bfd11",
  /**
   * TRIG-1 (docs/backlog/TRIG-1-repeated-trigger-by-situation-tag.md): entries tagged transition, demand or denied are
   * grouped as one repeated trigger by the tag, not by their wording. No rule, priority or cooldown changes.
   */
  "blm-ruleset-11": "89124057b87bfd11",
};
