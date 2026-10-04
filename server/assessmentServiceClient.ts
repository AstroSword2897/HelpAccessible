import { MIN_SERVICE_TOKEN_LENGTH } from "@shared/service-auth/policy";

/**
 * Assessment-service client + feature flags (default OFF).
 */
export const ASSESSMENT_SERVICE_TIMEOUT_MS = 2000;

export function getAssessmentServiceUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const raw = env.ASSESSMENT_SERVICE_URL?.trim();
  return raw ? raw.replace(/\/$/, "") : undefined;
}

export function isAssessmentViaService(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.ASSESSMENT_VIA_SERVICE?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

/** Shared secret the assessment proxy presents to assessment-service (X-Auxel-Service-Token). */
export function getAssessmentServiceToken(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env.ASSESSMENT_SERVICE_TOKEN?.trim() || undefined;
}

/** Fail-closed at boot when ASSESSMENT_VIA_SERVICE is on without a URL or service token. */
export function assertAssessmentViaServicePolicy(env: NodeJS.ProcessEnv = process.env): void {
  if (!isAssessmentViaService(env)) return;
  if (!getAssessmentServiceUrl(env)) {
    throw new Error(
      "ASSESSMENT_VIA_SERVICE is enabled but ASSESSMENT_SERVICE_URL is unset. Set the assessment-service base URL or disable the flag.",
    );
  }
  const token = getAssessmentServiceToken(env);
  if (!token) {
    throw new Error(
      "ASSESSMENT_VIA_SERVICE is enabled but ASSESSMENT_SERVICE_TOKEN is unset. assessment-service rejects unauthenticated callers; set the shared service token or disable the flag.",
    );
  }
  // assessment-service refuses to start with a shorter token, so the proxy would only ever see 502s.
  if (token.length < MIN_SERVICE_TOKEN_LENGTH) {
    throw new Error(`ASSESSMENT_SERVICE_TOKEN must be at least ${MIN_SERVICE_TOKEN_LENGTH} characters (assessment-service refuses to start with less).`);
  }
}
