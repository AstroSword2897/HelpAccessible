/**
 * Consolidation package 5 (docs/behavior/REPORTING_AND_REVIEW.md §1.2, F-06): the assessment's recommended tablet
 * complexity and the profile's applied one are different states. Status says which: applied, applying, not applied.
 */
export type ApplicationStatus = "applied" | "applying" | "not_applied";

export const APPLICATION_STATUS_LABELS: Readonly<Record<ApplicationStatus, string>> = {
  applied: "Applied",
  applying: "Applying…",
  not_applied: "Not applied",
};

export function applicationStatus(recommended: number, applied: number | null | undefined, applying = false): ApplicationStatus {
  if (applied === recommended) return "applied";
  return applying ? "applying" : "not_applied";
}
