/**
 * Postgres error codes, read safely (docs/security/DEPENDENCY_AUDIT_2026-12-06.md, drizzle 0.45).
 *
 * drizzle-orm 0.44+ wraps every driver error in DrizzleQueryError and puts the driver's error in `.cause`, so code
 * that read `err.code` got undefined. Read a Postgres code only through pgErrorCode: it walks the error and its cause
 * chain (bounded, cycle-safe) and returns the first SQLSTATE it finds.
 */

/** A Postgres SQLSTATE: classes 00-58 plus F0, HV, P0, XX. Excludes Node system codes such as EPIPE or EPERM. */
const SQLSTATE = /^(?:[0-9]{2}|F0|HV|P0|XX)[0-9A-Z]{3}$/;
const MAX_CAUSE_DEPTH = 5;

export const PG_UNIQUE_VIOLATION = "23505";

export function pgErrorCode(err: unknown): string | undefined {
  const seen = new Set<unknown>();
  let current: unknown = err;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth++) {
    if (!current || typeof current !== "object" || seen.has(current)) return undefined;
    seen.add(current);
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && SQLSTATE.test(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}
