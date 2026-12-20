/**
 * Query parameters never leave the database layer in an error (docs/security/DEPENDENCY_AUDIT_2026-12-06.md; SEC-07).
 *
 * drizzle-orm 0.44+ throws DrizzleQueryError("Failed query: <sql>\nparams: <values>"). The values are emails,
 * password hashes and child notes, and about 100 call sites log err.message or the error itself. Every pg query
 * error is created in one place, PgPreparedQuery.prototype.queryWithCache, so that method is wrapped once (from
 * server/db.ts). Each DrizzleQueryError is replaced by a new one of the same class: the same SQL text (which has
 * placeholders, not values), params shown only as "[N redacted]", and the driver error kept as `cause` (codes:
 * pgErrors.ts).
 *
 * If a drizzle upgrade removes the hook point, installing throws at start-up instead of silently leaking, and
 * queryErrorPrivacy.test.ts (a failing query through a real drizzle instance) fails first.
 */
import { DrizzleQueryError } from "drizzle-orm";
import { PgPreparedQuery } from "drizzle-orm/pg-core";

const INSTALLED = Symbol.for("auxel.queryErrorPrivacy.installed");

type QueryWithCache = (this: unknown, ...args: unknown[]) => Promise<unknown>;

/** The same error without its parameter values; anything else is returned unchanged. */
export function withoutQueryParams(err: unknown): unknown {
  if (!(err instanceof DrizzleQueryError)) return err;
  const count = Array.isArray(err.params) ? err.params.length : 0;
  return new DrizzleQueryError(err.query, [`[${count} redacted]`], err.cause instanceof Error ? err.cause : undefined);
}

export function installQueryErrorPrivacy(): void {
  const proto = PgPreparedQuery.prototype as unknown as { queryWithCache?: QueryWithCache; [INSTALLED]?: boolean };
  if (proto[INSTALLED]) return;
  const original = proto.queryWithCache;
  if (typeof original !== "function") {
    throw new Error("drizzle-orm changed: PgPreparedQuery.prototype.queryWithCache is missing; update server/storage/db/queryErrorPrivacy.ts");
  }
  proto.queryWithCache = async function (this: unknown, ...args: unknown[]) {
    try {
      return await original.apply(this, args);
    } catch (err) {
      throw withoutQueryParams(err);
    }
  };
  proto[INSTALLED] = true;
}
