/**
 * ADP-2 §3.2 (owner, 2026-12-21): "for an unanswered domain mark it for review later and do not include it for
 * consideration". The four domains the adaptive baseline reads, in questionnaire order, with their questionnaire
 * titles. A domain is not answered when its score is missing or not a whole number from 1 to 3; a domain with no
 * answers is stored as 0 (`domainScoresFromAnswers`).
 */
export const ADAPTIVE_ASSESSED_DOMAINS = [
  { domain: "communication", label: "Communication" },
  { domain: "social", label: "Social" },
  { domain: "adaptive", label: "Adaptive / Self-help" },
  { domain: "play", label: "Play" },
] as const;

export type AdaptiveAssessedDomain = (typeof ADAPTIVE_ASSESSED_DOMAINS)[number];

function isAnsweredScore(value: unknown): boolean {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 3;
}

export function unansweredAdaptiveDomains(
  domainScores: Readonly<Record<string, unknown>> | null | undefined,
): AdaptiveAssessedDomain[] {
  return ADAPTIVE_ASSESSED_DOMAINS.filter(({ domain }) => !isAnsweredScore(domainScores?.[domain]));
}
