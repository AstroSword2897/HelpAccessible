import type { BehaviorPatternId } from "./patternTaxonomy";

export type ConflictPair = {
  a: BehaviorPatternId;
  b: BehaviorPatternId;
  winner: BehaviorPatternId;
  rationale: string;
};

/**
 * Mutually exclusive insight pairs — lower-priority member removed before return.
 * Priority rationale: safety and actionable learning signals beat informational trends.
 */
export const CONFLICTING_INSIGHT_PAIRS: ConflictPair[] = [
  {
    a: "ENGAGEMENT_STEADY",
    b: "HIGH_PROMPT_DEPENDENCY",
    winner: "HIGH_PROMPT_DEPENDENCY",
    rationale: "Incomplete lesson cycles are actionable; steady comm alone is insufficient when prompts fail.",
  },
  {
    a: "SEVERITY_EASING",
    b: "HIGH_CONTEXT_TAG_LOAD",
    winner: "HIGH_CONTEXT_TAG_LOAD",
    rationale: "Residual trigger context remains relevant even if weekly high-severity rate dipped.",
  },
  {
    a: "SEVERITY_EASING",
    b: "SEVERITY_RISING",
    winner: "SEVERITY_RISING",
    rationale: "Safety-first: rising severity supersedes easing signal in the same window.",
  },
  {
    a: "ENGAGEMENT_STEADY",
    b: "INTERACTION_DATA_GAP",
    winner: "INTERACTION_DATA_GAP",
    rationale: "Missing overlap between ABC logs and tablet taps is a data-quality signal, not an engagement practice.",
  },
  {
    a: "ENGAGEMENT_STEADY",
    b: "ENGAGEMENT_GAP",
    winner: "ENGAGEMENT_GAP",
    rationale: "Legacy alias: missing overlap is a data-quality signal, not an engagement practice.",
  },
];

export function resolveConflictingPatterns<T extends { patternId: BehaviorPatternId; evidence?: { instanceKey?: string } }>(
  patterns: T[],
): T[] {
  const toRemove = new Set<string>();

  for (const pair of CONFLICTING_INSIGHT_PAIRS) {
    const aPatterns = patterns.filter((p) => p.patternId === pair.a);
    const bPatterns = patterns.filter((p) => p.patternId === pair.b);
    if (aPatterns.length === 0 || bPatterns.length === 0) continue;

    const loser = pair.winner === pair.a ? pair.b : pair.a;
    for (const p of patterns.filter((x) => x.patternId === loser)) {
      const key = `${p.patternId}:${p.evidence?.instanceKey ?? ""}`;
      toRemove.add(key);
    }
  }

  return patterns.filter((p) => !toRemove.has(`${p.patternId}:${p.evidence?.instanceKey ?? ""}`));
}
