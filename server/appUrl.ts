/** Canonical app base URL for links in emails (crisis alerts, therapist invites, password reset). */
export function getAppUrl(): string {
  return (
    process.env.PUBLIC_APP_URL?.trim() ||
    process.env.APP_URL?.trim() ||
    "http://localhost:3000"
  ).replace(/\/$/, "");
}
