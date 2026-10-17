import { MIN_SERVICE_TOKEN_LENGTH } from "@shared/service-auth/policy";

/**
 * Feature flag for delegating session verification to auth-service.
 * Default off — local Redis / public.sessions lookup unchanged.
 */
export function isAuthVerifyViaServiceEnabled(): boolean {
  const raw = process.env.AUTH_VERIFY_VIA_SERVICE?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

/**
 * Fail-closed at boot when the flag is on without AUTH_SERVICE_URL, or without the service token
 * auth-service requires (B6): every verify call would otherwise be refused.
 */
export function assertAuthVerifyViaServicePolicy(): void {
  if (!isAuthVerifyViaServiceEnabled()) return;
  if (!process.env.AUTH_SERVICE_URL?.trim()) {
    throw new Error(
      "AUTH_VERIFY_VIA_SERVICE is enabled but AUTH_SERVICE_URL is unset. Set the auth-service base URL or disable the flag.",
    );
  }
  const token = process.env.AUTH_SERVICE_TOKEN?.trim() ?? "";
  if (!token) {
    throw new Error("AUTH_VERIFY_VIA_SERVICE is enabled but AUTH_SERVICE_TOKEN is unset; auth-service refuses callers without it.");
  }
  if (token.length < MIN_SERVICE_TOKEN_LENGTH) {
    throw new Error(`AUTH_SERVICE_TOKEN must be at least ${MIN_SERVICE_TOKEN_LENGTH} characters (auth-service refuses to start with less).`);
  }
}
