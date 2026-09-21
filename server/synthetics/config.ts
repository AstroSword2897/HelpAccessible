import type { DatabaseBootStatus } from "../startupDiagnostics";
import { isDatabaseConfigured } from "../storage/helpers";
import { isSyntheticsEnabled, syntheticsSharedSecret } from "./guard";
import { syntheticCaregiverPin } from "./caregiverPin";

export function syntheticsEnvironment(): string {
  return process.env.SYNTHETICS_ENVIRONMENT?.trim() || "staging";
}

/** Fail fast when synthetics routes are enabled without a durable lease store. */
export function assertSyntheticsPolicy(dbStatus: DatabaseBootStatus): void {
  if (!isSyntheticsEnabled()) return;

  const secret = syntheticsSharedSecret();
  if (!secret || secret.length < 16) {
    throw new Error(
      "SYNTHETICS_ENABLED requires SYNTHETICS_SHARED_SECRET (at least 16 characters).",
    );
  }

  // Validates format / presence outside Vitest (throws if unset in staging/prod).
  syntheticCaregiverPin();

  if (!isDatabaseConfigured || dbStatus !== "connected") {
    throw new Error(
      "SYNTHETICS_ENABLED requires PostgreSQL (DATABASE_URL connected). In-memory storage cannot lease accounts.",
    );
  }
}
