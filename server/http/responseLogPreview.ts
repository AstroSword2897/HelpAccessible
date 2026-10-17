/**
 * What of an `/api` JSON response is written to the request log (`response_preview`).
 */

const SENSITIVE_LOG_KEYS = new Set([
  "password",
  "newpassword",
  "currentpassword",
  "passwordhash",
  "token",
  "resettoken",
  "otp",
  "authorization",
  "cookie",
  "secret",
  "antecedent",
  "behavior",
  "consequence",
  "notes",
]);

export function responseLogPreview(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(responseLogPreview);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_LOG_KEYS.has(k.toLowerCase())) {
        out[k] = "[redacted]";
      } else {
        out[k] = responseLogPreview(v);
      }
    }
    return out;
  }
  return value;
}
