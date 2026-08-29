/**
 * Feature flag for delegating session verification to auth-service.
 * Default off — local Redis / public.sessions lookup unchanged.
 */
export function isAuthVerifyViaServiceEnabled(): boolean {
  const raw = process.env.AUTH_VERIFY_VIA_SERVICE?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

/** Fail-closed at boot when the flag is on without AUTH_SERVICE_URL. */
export function assertAuthVerifyViaServicePolicy(): void {
  if (!isAuthVerifyViaServiceEnabled()) return;
  if (!process.env.AUTH_SERVICE_URL?.trim()) {
    throw new Error(
      "AUTH_VERIFY_VIA_SERVICE is enabled but AUTH_SERVICE_URL is unset. Set the auth-service base URL or disable the flag.",
    );
  }
}
