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
