import { createHmac } from "crypto";
import { metrics, type Counter } from "@opentelemetry/api";

/**
 * Public dev key. Anyone with the code can enumerate small child ids against it, so it is only
 * acceptable in development and test (AUDIT-2 AUX-AUD-09). mlplatform/etl/child_hash.py mirrors this.
 */
export const PUBLIC_DEFAULT_TELEMETRY_KEY = "auxel-dev-telemetry-hash";
export const MIN_TELEMETRY_SECRET_LENGTH = 16;

type Env = Record<string, string | undefined>;

function isDevOrTest(env: Env): boolean {
  const auxel = env.AUXEL_ENV?.trim().toLowerCase();
  if (auxel) return auxel === "development" || auxel === "test";
  return env.NODE_ENV === "development" || env.NODE_ENV === "test";
}

/** The HMAC key for child pseudonyms; throws when only the public default would be available. */
export function resolveTelemetryHashKey(env: Env = process.env): string {
  const configured = env.TELEMETRY_HASH_SECRET?.trim() || env.SESSION_SECRET?.trim();
  if (configured) {
    if (configured === PUBLIC_DEFAULT_TELEMETRY_KEY) {
      throw new Error("TELEMETRY_HASH_SECRET must not be the public default key: child pseudonyms would be reversible.");
    }
    if (configured.length < MIN_TELEMETRY_SECRET_LENGTH) {
      throw new Error(`TELEMETRY_HASH_SECRET must be at least ${MIN_TELEMETRY_SECRET_LENGTH} characters.`);
    }
    return configured;
  }
  if (isDevOrTest(env)) return PUBLIC_DEFAULT_TELEMETRY_KEY;
  throw new Error(
    "TELEMETRY_HASH_SECRET (or SESSION_SECRET) is required outside development/test: without it child " +
      "pseudonyms use the public default key and can be reversed by enumerating child ids.",
  );
}

/** Fail-closed at boot; see resolveTelemetryHashKey. */
export function assertTelemetryHashPolicy(env: Env = process.env): void {
  resolveTelemetryHashKey(env);
}

/** Emitted instead of a reversible hash if the key is missing at runtime (boot normally prevents it). */
const UNKEYED_PLACEHOLDER = "0".repeat(16);

let unkeyedHash: Counter | undefined;

/** OBS-1 §2.5: auxel_telemetry_unkeyed_hash_total must stay 0; startup already refuses to run without a key. */
function countUnkeyedHash(): void {
  unkeyedHash ??= metrics.getMeter("auxel").createCounter("telemetry.unkeyed_hash", {
    description: "Child pseudonyms replaced by the constant placeholder because no telemetry hash key was available",
  });
  unkeyedHash.add(1);
}

/**
 * Opaque child correlation for OTEL span attributes (G6).
 * Never put raw numeric child ids on spans. Never throws: it runs on the crisis path.
 */
export function hashChildIdForTelemetry(childId: number): string {
  let secret: string;
  try {
    secret = resolveTelemetryHashKey();
  } catch {
    // No key: never throw on the crisis path, never emit a reversible hash; count it instead.
    countUnkeyedHash();
    return UNKEYED_PLACEHOLDER;
  }
  return createHmac("sha256", secret).update(`child:${childId}`).digest("hex").slice(0, 16);
}

/** Span attributes for crisis.evaluate* — hashed id only. */
export function crisisChildSpanAttrs(childId: number): Record<string, string> {
  return { "child.id_hash": hashChildIdForTelemetry(childId) };
}
