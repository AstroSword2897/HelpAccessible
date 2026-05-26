import { z } from "zod";
import { ADAPTIVE_MIN_SEQUENCE, ADAPTIVE_STATE_SCHEMA_VERSION } from "./constants";
import { adaptiveEventRecordSchema, adaptiveEventTypeSchema } from "./events";
import { adaptiveLandscapeIdSchema } from "./model";
import { adaptivePolicyEvaluationSchema } from "./policies";
import { derivedUiContractSchema } from "./uiContract";
import { adaptiveStateVectorSchema } from "./model";

export const adaptiveStateSnapshotSchema = z.object({
  childId: z.number().int().positive(),
  schemaVersion: z.literal(ADAPTIVE_STATE_SCHEMA_VERSION),
  sequenceNumber: z.number().int().min(ADAPTIVE_MIN_SEQUENCE),
  state: adaptiveStateVectorSchema,
  lastEventId: z.string().min(8).max(128),
  lastEventType: adaptiveEventTypeSchema,
  createdAtMs: z.number().int().min(0),
});
export type AdaptiveStateSnapshot = z.infer<typeof adaptiveStateSnapshotSchema>;

export const adaptiveHistoryEntrySchema = z.object({
  snapshot: adaptiveStateSnapshotSchema,
  event: adaptiveEventRecordSchema,
});
export type AdaptiveHistoryEntry = z.infer<typeof adaptiveHistoryEntrySchema>;

export const adaptiveAuditEntrySchema = z.object({
  childId: z.number().int().positive(),
  schemaVersion: z.literal(ADAPTIVE_STATE_SCHEMA_VERSION),
  sequenceNumber: z.number().int().min(ADAPTIVE_MIN_SEQUENCE),
  event: adaptiveEventRecordSchema,
  evaluation: adaptivePolicyEvaluationSchema,
  landscapeId: adaptiveLandscapeIdSchema,
  uiContract: derivedUiContractSchema,
  createdAtMs: z.number().int().min(0),
});
export type AdaptiveAuditEntry = z.infer<typeof adaptiveAuditEntrySchema>;
