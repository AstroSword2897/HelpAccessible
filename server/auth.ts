/**
 * Auth utilities — now delegates password work to the security module.
 * Kept as a thin re-export layer so existing imports continue to work.
 */
export { hashPassword, verifyPassword } from "./security/password";

const RECAPTCHA_VERIFY_URL = "https://www.google.com/recaptcha/api/siteverify";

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
  if (!secret) return { success: true };
  try {
    const data = await verifyRecaptcha(secret, token, action);
    const error = data["error-codes"]?.[0];
    if (!data.success) return { success: false, error };
    if (action && data.score != null && data.score < 0.5) return { success: false, error: "low_score" };
    return { success: true, score: data.score };
  } catch {
    return { success: false, error: "verify_failed" };
  }
}

/** reCAPTCHA v2 checkbox – verify with v2 secret. */
export async function verifyRecaptchaV2(
  token: string
): Promise<{ success: boolean; error?: string }> {
  const secret = process.env.RECAPTCHA_V2_SECRET_KEY;
  if (!secret) return { success: true };
  try {
    const data = await verifyRecaptcha(secret, token);
    const error = data["error-codes"]?.[0];
    return { success: !!data.success, error };
  } catch {
    return { success: false, error: "verify_failed" };
  }
}
