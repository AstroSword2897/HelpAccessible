/**
 * Fail-closed dual-write helpers for auth schema shadow tables.
 * RFC: docs/adr/002-auth-schema-dual-write.md
 */
import type { SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { logger } from "../../log";
import { recordAuthDualWriteAttempt } from "../../observability/metrics";

export type AuthShadowTable =
  | "users"
  | "sessions"
  | "therapist_invites"
  | "therapist_child_links";

export type AuthShadowOperation = "insert" | "update" | "delete";

/** Drizzle db or transaction — insert/update/delete chain is awaited. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AuthDualWriteTx = any;

export function isAuthDualWriteEnabled(): boolean {
  const raw = process.env.AUTH_SCHEMA_DUAL_WRITE?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

function emit(
  table: AuthShadowTable,
  operation: AuthShadowOperation,
  status: "success" | "failure",
  err?: unknown,
): void {
  recordAuthDualWriteAttempt({ table, operation, status });
  const payload = {
    event_type: "auth_dual_write",
    table,
    operation,
    status,
    error: err instanceof Error ? err.message : err != null ? String(err) : undefined,
  };
  if (status === "failure") {
    logger.error(payload, "auth dual-write shadow failure");
  } else {
    logger.debug(payload, "auth dual-write shadow ok");
  }
}

/**
 * When dual-write is on, runs fn and records metrics. Errors propagate (fail-closed).
 * When off, no-op.
 */
export async function withAuthShadow(
  table: AuthShadowTable,
  operation: AuthShadowOperation,
  fn: () => Promise<void>,
): Promise<void> {
  if (!isAuthDualWriteEnabled()) return;
  try {
    await fn();
    emit(table, operation, "success");
  } catch (err) {
    emit(table, operation, "failure", err);
    throw err;
  }
}

export async function shadowInsert(
  tx: AuthDualWriteTx,
  table: AuthShadowTable,
  drizzleTable: PgTable,
  values: Record<string, unknown> | Record<string, unknown>[],
): Promise<void> {
  await withAuthShadow(table, "insert", async () => {
    await tx.insert(drizzleTable).values(values);
  });
}

export async function shadowUpdate(
  tx: AuthDualWriteTx,
  table: AuthShadowTable,
  drizzleTable: PgTable,
  values: Record<string, unknown>,
  where: SQL | undefined,
): Promise<void> {
  await withAuthShadow(table, "update", async () => {
    await tx.update(drizzleTable).set(values).where(where);
  });
}

export async function shadowDelete(
  tx: AuthDualWriteTx,
  table: AuthShadowTable,
  drizzleTable: PgTable,
  where: SQL | undefined,
): Promise<void> {
  await withAuthShadow(table, "delete", async () => {
    await tx.delete(drizzleTable).where(where);
  });
}
