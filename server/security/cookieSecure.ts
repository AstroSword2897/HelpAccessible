/**
 * Whether session cookies should set the Secure flag.
 * Prefer explicit COOKIE_SECURE; otherwise follow the canonical public URL scheme
 * (HTTPS-first via getAppUrl).
 */
import { getAppUrl } from "../appUrl";

export function shouldUseSecureCookies(): boolean {
  const explicit = process.env.COOKIE_SECURE?.trim().toLowerCase();
  if (explicit === "1" || explicit === "true" || explicit === "yes") return true;
  if (explicit === "0" || explicit === "false" || explicit === "no") return false;

  const publicUrl = getAppUrl().toLowerCase();
  if (publicUrl.startsWith("https://")) return true;
  if (publicUrl.startsWith("http://")) return false;

  return process.env.NODE_ENV === "production";
}
