import { createHmac } from "crypto";

/**
 * Opaque child correlation for OTEL span attributes (G6).
 * Never put raw numeric child ids on spans.
 */
export function hashChildIdForTelemetry(childId: number): string {
  const secret =
    process.env.TELEMETRY_HASH_SECRET?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    "auxel-dev-telemetry-hash";
  return createHmac("sha256", secret).update(`child:${childId}`).digest("hex").slice(0, 16);
}

/** Span attributes for crisis.evaluate* — hashed id only. */
export function crisisChildSpanAttrs(childId: number): Record<string, string> {
  return { "child.id_hash": hashChildIdForTelemetry(childId) };
}
