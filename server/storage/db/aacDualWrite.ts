/**
 * Fail-closed dual-write helpers for aac schema shadow tables.
 * RFC: docs/adr/008-aac-schema-dual-write.md
 *
 * Consistency contract (strict dual-write):
 * - When AAC_SCHEMA_DUAL_WRITE is off, this is a no-op.
 * - When on, `fn` must use the same Drizzle transaction as the primary write.
 * - Shadow failure is rethrown so the primary insert rolls back.
 * - Do not catch-and-continue around `withAacShadow` in callers.
 */

import { logger } from "../../log";
import { recordAacDualWriteAttempt } from "../../observability/metrics";

export function catalogVersionFromPayload(payload: unknown): string | null {
  if (!payload || typeof payload !== "object" || !("catalogVersion" in payload)) return null;
  const raw = (payload as { catalogVersion?: unknown }).catalogVersion;
  return raw == null ? null : String(raw);
}

export type AacShadowTable = "tablet_events" | "boards" | "tiles" | "child_board_settings";
export type AacShadowOperation = "insert" | "update" | "delete";

export function isAacDualWriteEnabled(): boolean {
  const raw = process.env.AAC_SCHEMA_DUAL_WRITE?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

function emit(
  table: AacShadowTable,
  operation: AacShadowOperation,
  status: "success" | "failure",
  err?: unknown,
): void {
  recordAacDualWriteAttempt({ table, operation, status });
  const payload = {
    event_type: "aac_dual_write",
    table,
    operation,
    status,
    error: err instanceof Error ? err.message : err != null ? String(err) : undefined,
  };
  if (status === "failure") {
    logger.error(payload, "aac dual-write shadow failure");
  } else {
    logger.debug(payload, "aac dual-write shadow ok");
  }
}

export async function withAacShadow(
  table: AacShadowTable,
  operation: AacShadowOperation,
  fn: () => Promise<void>,
): Promise<void> {
  if (!isAacDualWriteEnabled()) return;
  try {
    await fn();
    emit(table, operation, "success");
  } catch (err) {
    emit(table, operation, "failure", err);
    throw err;
  }
}
