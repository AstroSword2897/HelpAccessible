/**
 * What of an `/api` JSON response is written to the request log (`response_preview`). OBS-1 §2.4 and the
 * telemetry policy (docs/observability/metric-registry.md §4 "Logs"): an **allowlist**, not a denylist.
 * The log keeps the response's shape (its top-level field names, or a list's length) and the values of a
 * few fields that hold no personal data. Everything else a response carries (names, Talk words, emails,
 * care-plan text) never reaches the log, whatever its key is called.
 */

/** Values safe to log from any response: codes and counts the server itself sets. */
const LOGGED_VALUES = ["code", "accepted", "deduped", "schemaVersion"] as const;

/** An error's `message` is the server's own wording; a success's message can echo what a person typed. */
const ERROR_STATUS_MIN = 400;

type ObjectPreview = { fields: string[] } & Partial<Record<(typeof LOGGED_VALUES)[number] | "message", unknown>>;
export type ResponseLogPreview = ObjectPreview | { items: number } | { type: string };

function isLoggableScalar(value: unknown): boolean {
  return typeof value === "number" || typeof value === "boolean" || typeof value === "string";
}

export function responseLogPreview(body: unknown, statusCode: number): ResponseLogPreview {
  if (Array.isArray(body)) return { items: body.length };
  if (body === null || typeof body !== "object") return { type: body === null ? "null" : typeof body };

  const record = body as Record<string, unknown>;
  const values = LOGGED_VALUES.filter((key) => isLoggableScalar(record[key])).map((key) => [key, record[key]]);
  const message =
    statusCode >= ERROR_STATUS_MIN && typeof record.message === "string" ? [["message", record.message]] : [];
  return { fields: Object.keys(record), ...Object.fromEntries([...values, ...message]) };
}
