/**
 * Caregiver PIN for synthetic/test accounts only.
 * Never hard-code a production PIN — provisioners must set SYNTHETICS_CAREGIVER_PIN
 * (4–6 digits). Vitest may omit the env var and use a well-known test default.
 */
export function syntheticCaregiverPin(): string {
  const fromEnv = process.env.SYNTHETICS_CAREGIVER_PIN?.trim();
  if (fromEnv) {
    if (!/^\d{4,6}$/.test(fromEnv)) {
      throw new Error("SYNTHETICS_CAREGIVER_PIN must be 4–6 digits.");
    }
    return fromEnv;
  }
  if (process.env.NODE_ENV === "test" || process.env.VITEST) {
    return "2468";
  }
  throw new Error(
    "SYNTHETICS_CAREGIVER_PIN is required to provision synthetic caregiver PINs (4–6 digits).",
  );
}
