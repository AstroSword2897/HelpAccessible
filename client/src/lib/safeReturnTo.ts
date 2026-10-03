/**
 * Post-login redirect targets. Only same-origin paths on an explicit allowlist are honoured, so a
 * crafted `?returnTo=` can never send a freshly signed-in user to another origin (open redirect).
 */
const ALLOWED_RETURN_PATHS = new Set(["/dashboard/therapist/accept"]);

export function safeReturnTo(raw: string | null | undefined): string | null {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(raw, "https://auxel.invalid");
  } catch {
    return null;
  }
  if (url.origin !== "https://auxel.invalid" || !ALLOWED_RETURN_PATHS.has(url.pathname)) return null;
  return `${url.pathname}${url.search}`;
}

export function therapistAcceptLoginHref(token: string): string {
  const returnTo = `/dashboard/therapist/accept?token=${encodeURIComponent(token)}`;
  return `/login?returnTo=${encodeURIComponent(returnTo)}`;
}
