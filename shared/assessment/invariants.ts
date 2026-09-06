/**
 * Invariant A: skill-assessment HTTP bodies must not leak shadow fields.
 */
export function assertNoShadowLeakage(body: unknown): void {
  if (body == null || typeof body !== "object") return;
  const obj = body as Record<string, unknown>;
  const banned = ["theta", "cutpoint_version", "cutpointVersion", "shadowSupportLevel", "shadow_support_level"];
  for (const key of Object.keys(obj)) {
    if (banned.includes(key) || key.startsWith("shadow") || key.startsWith("shadow_")) {
      throw new Error(`Invariant A violated: response contains ${key}`);
    }
  }
}

/**
 * Invariant B: assessment_responses shape must not include child identifiers.
 */
export const ASSESSMENT_RESPONSE_FORBIDDEN_COLUMNS = [
  "child_id",
  "childId",
  "user_id",
  "userId",
  "email",
  "name",
] as const;
