import {
  assertNoBannedPlayCommFields,
  functionalSupportEventSchema,
  type FunctionalSupportEvent,
} from "@shared/learn-and-play/play-comm";

/**
 * POST a functional_support event. Never invents scoring fields.
 * Feature-gated server returns 404 when Learn & Play is off.
 */
export async function postFunctionalSupportEvent(
  event: FunctionalSupportEvent,
): Promise<{ accepted: boolean }> {
  const parsed = functionalSupportEventSchema.parse(event);
  assertNoBannedPlayCommFields(parsed, "FunctionalSupportEvent");
  const res = await fetch("/api/learn-and-play/functional-support-events", {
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
