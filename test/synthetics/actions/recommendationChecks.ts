/**
 * Pure checks the synthetic journeys share for the recommendations response (docs/MAPS_SYNTHETIC_TESTING.md,
 * "Against a production build with nothing signed"). They reuse the app's own rules instead of a second copy:
 * the dashboard's display rule and the engine's warning codes.
 */
import { PIPELINE_WARNING_CODES } from "../../../shared/behavior/engine/warningCodes";
import { isAwaitingClinicalReview, visibleRecommendations } from "../../../client/src/lib/recommendationDisclosure";

type GatedRecommendation = { eligible?: boolean; reason?: string };

const KNOWN_WARNINGS: ReadonlySet<string> = new Set(PIPELINE_WARNING_CODES);

/**
 * Why a caregiver step needing a suggestion's button cannot run, or null when it must run (and fail if the button is
 * missing). Non-null only when nothing is visible because no BCBA has signed the ideas: the same state in which the
 * dashboard shows "No reviewed suggestions are available yet".
 */
export function unsignedBlockReason(recommendations: readonly GatedRecommendation[]): string | null {
  if (!isAwaitingClinicalReview(recommendations, visibleRecommendations(recommendations))) return null;
  return "no suggestion is signed off in this environment (release/blm-signoffs.json), so production shows none to add or mark done";
}

/** The warning codes the engine does not define. */
export function unexpectedWarningCodes(codes: readonly string[]): string[] {
  return codes.filter((code) => !KNOWN_WARNINGS.has(code));
}
