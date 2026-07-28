/** Canonical public base URL for links in emails (crisis, invites, password reset). HTTPS-first. */
export function getAppUrl(): string {
  return (
    process.env.PUBLIC_APP_URL?.trim() ||
    process.env.APP_URL?.trim() ||
    "https://localhost"
  ).replace(/\/$/, "");
}
