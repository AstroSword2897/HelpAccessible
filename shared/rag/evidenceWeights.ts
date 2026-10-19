/**
 * Plan 5.F F-3: passage weights from caregiver marks. Pure and deterministic.
 * - Explicit marks only; each household counts once per passage (its latest mark in the window).
 * - Smoothed (Laplace): score = (helpful + 1) / (households + 2), so a few marks cannot swing it far.
 * - Emitted only with at least `minHouseholds` households; below that a passage has no weight.
 * - A change of `swingThreshold` or more from the previous version goes to clinician review.
 * Weights may only reorder passages within one intervention; they never touch recommendations. They are
 * computed in shadow until the owner switches them on.
 */

export const EvidenceWeighting = {
  windowWeeks: 12,
  minHouseholds: 10,
  swingThreshold: 0.3,
  maxMarksPerHouseholdPerDay: 30,
} as const;

export type EvidenceMark = {
  householdId: number;
  evidenceId: string;
  interventionId: string;
  helpful: boolean;
  weekStart: string;
};

export type EvidenceWeight = {
  interventionId: string;
  evidenceId: string;
  score: number;
  households: number;
  swingReview: boolean;
};

const SWING_EPSILON = 1e-9;

const key = (interventionId: string, evidenceId: string) => `${interventionId}\u0000${evidenceId}`;

export function computeEvidenceWeights(
  marks: readonly EvidenceMark[],
  previous: ReadonlyMap<string, number>,
  windowStart: string,
): EvidenceWeight[] {
  const latest = new Map<string, EvidenceMark>();
  for (const m of marks) {
    if (m.weekStart < windowStart) continue;
    const k = `${key(m.interventionId, m.evidenceId)}\u0000${m.householdId}`;
    const prior = latest.get(k);
    if (!prior || m.weekStart > prior.weekStart) latest.set(k, m);
  }
  const tally = new Map<string, { helpful: number; households: number }>();
  for (const m of latest.values()) {
    const k = key(m.interventionId, m.evidenceId);
    const t = tally.get(k) ?? { helpful: 0, households: 0 };
    tally.set(k, { helpful: t.helpful + (m.helpful ? 1 : 0), households: t.households + 1 });
  }
  return [...tally.entries()]
    .filter(([, t]) => t.households >= EvidenceWeighting.minHouseholds)
    .map(([k, t]) => {
      const [interventionId, evidenceId] = k.split("\u0000");
      const score = (t.helpful + 1) / (t.households + 2);
      const prev = previous.get(k);
      return {
        interventionId,
        evidenceId,
        score,
        households: t.households,
        // Tolerance so a swing of exactly the threshold counts despite floating-point rounding.
        swingReview: prev !== undefined && Math.abs(score - prev) >= EvidenceWeighting.swingThreshold - SWING_EPSILON,
      };
    })
    .sort((a, b) => a.interventionId.localeCompare(b.interventionId) || a.evidenceId.localeCompare(b.evidenceId));
}

export const weightKey = key;
