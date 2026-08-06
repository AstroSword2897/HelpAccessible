/** Fail-closed controls for the ADR 003 voice-schema transition. */
import { logger } from "../../log";
import { recordVoiceDualWriteAttempt } from "../../observability/metrics";

export type VoiceShadowTable =
  | "enrollments"
  | "voice_usage_events"
  | "voice_system_events"
  | "pronunciation_overrides";

export type VoiceShadowOperation = "insert" | "update" | "delete";

function enabled(raw: string | undefined): boolean {
  return ["1", "true", "yes", "on"].includes(raw?.trim().toLowerCase() ?? "");
}

export function isVoiceSchemaDualWriteEnabled(): boolean {
  return enabled(process.env.VOICE_SCHEMA_DUAL_WRITE);
}

export function isVoiceObjectDualWriteEnabled(): boolean {
  return enabled(process.env.VOICE_OBJECT_DUAL_WRITE);
}

function emit(
  table: VoiceShadowTable,
  operation: VoiceShadowOperation,
  status: "success" | "failure",
  error?: unknown,
): void {
  recordVoiceDualWriteAttempt({ table, operation, status });
  const event = {
    event_type: "voice_dual_write",
    table,
    operation,
    status,
    error: error instanceof Error ? error.message : error == null ? undefined : String(error),
  };
  if (status === "failure") {
    logger.error(event, "voice dual-write shadow failure");
  } else {
    logger.debug(event, "voice dual-write shadow ok");
  }
}

/**
 * Execute a shadow mutation only while the schema transition flag is enabled.
 * Errors deliberately propagate so a surrounding database transaction fails.
 */
export async function withVoiceShadow(
  table: VoiceShadowTable,
  operation: VoiceShadowOperation,
  mutation: () => Promise<void>,
): Promise<void> {
  if (!isVoiceSchemaDualWriteEnabled()) return;
  try {
    await mutation();
    emit(table, operation, "success");
  } catch (error) {
    emit(table, operation, "failure", error);
    throw error;
  }
}
