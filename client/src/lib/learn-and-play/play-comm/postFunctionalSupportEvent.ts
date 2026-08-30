import {
  assertNoBannedPlayCommFields,
  functionalSupportEventSchema,
  type FunctionalSupportEvent,
} from "@shared/learn-and-play/play-comm";
import { api } from "@shared/routes";

/**
 * POST a functional_support event to durable play-comm storage.
 * Never invents scoring fields. Feature-gated server returns 404 when LAP is off.
 * Partner Mirror and review triage read this same table — do not POST the
 * /api/learn-and-play/functional-support-events shim (410 Gone).
 */
export async function postFunctionalSupportEvent(
  event: FunctionalSupportEvent,
): Promise<{ accepted: boolean }> {
  const parsed = functionalSupportEventSchema.parse(event);
  assertNoBannedPlayCommFields(parsed, "FunctionalSupportEvent");
  const res = await fetch(api.playComm.functionalSupportEvent.path, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(parsed),
  });
  if (res.status === 404) return { accepted: false };
  if (!res.ok) {
    throw new Error(`functional_support_events failed: ${res.status}`);
  }
  return { accepted: true };
}
