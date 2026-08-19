/**
 * Auth helpers: password hashing (argon2id with scrypt verify fallback) + reCAPTCHA.
 */
export {
  hashPassword,
  hashPasswordScryptLegacy,
  isLegacyScryptPasswordHash,
  needsPasswordRehash,
  verifyPassword,
} from "./security/password";

const RECAPTCHA_VERIFY_URL = "https://www.google.com/recaptcha/api/siteverify";

/** Captcha is required in production, or whenever REQUIRE_CAPTCHA is forced. */
function captchaIsRequired(): boolean {
  if (process.env.NODE_ENV === "production") return true;
  return process.env.REQUIRE_CAPTCHA === "1" || process.env.REQUIRE_CAPTCHA?.trim().toLowerCase() === "true";
}

/** Captcha may be skipped only when secrets are unset and captcha is not required. */
function captchaMaySkipWhenUnset(): boolean {
  return !captchaIsRequired();
}

/** Production (and REQUIRE_CAPTCHA) must have a verify secret configured. */
export function assertCaptchaPolicy(): void {
  if (!captchaIsRequired()) return;
  if (!process.env.RECAPTCHA_SECRET_KEY?.trim()) {
    throw new Error(
      "Production requires RECAPTCHA_SECRET_KEY (set REQUIRE_CAPTCHA=0 is ignored in production). Signup/login fail-closed without it.",
    );
  }
}

async function verifyRecaptcha(secret: string, response: string, action?: string) {
  const res = await fetch(RECAPTCHA_VERIFY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ secret, response, ...(action && { action }) }).toString(),
  });
  return (await res.json()) as { success: boolean; score?: number; "error-codes"?: string[] };
}

export async function verifyRecaptchaV3(
  token: string,
  action?: string
): Promise<{ success: boolean; score?: number; error?: string }> {
  const secret = process.env.RECAPTCHA_SECRET_KEY;
  if (!secret) {
    if (captchaMaySkipWhenUnset()) return { success: true };
    return { success: false, error: "captcha_not_configured" };
  }
  try {
    const data = await verifyRecaptcha(secret, token, action);
    if (!data.success) return { success: false, error: data["error-codes"]?.[0] };
    if (action && data.score != null && data.score < 0.5) return { success: false, error: "low_score" };
    return { success: true, score: data.score };
  } catch {
    return { success: false, error: "verify_failed" };
  }
}

export async function verifyRecaptchaV2(token: string): Promise<{ success: boolean; error?: string }> {
  const secret = process.env.RECAPTCHA_V2_SECRET_KEY;
  if (!secret) {
    if (captchaMaySkipWhenUnset()) return { success: true };
    return { success: false, error: "captcha_not_configured" };
  }
  try {
    const data = await verifyRecaptcha(secret, token);
    return { success: !!data.success, error: data["error-codes"]?.[0] };
  } catch {
    return { success: false, error: "verify_failed" };
  }
}
