/** Email OTP validity window (must match DB row `expires_at` semantics). */
export const PASSWORD_RESET_OTP_MINUTES = 2 as const;
export const PASSWORD_RESET_OTP_TTL_MS = PASSWORD_RESET_OTP_MINUTES * 60 * 1000;
