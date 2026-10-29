import { z } from "zod";
import {
  ADAPTIVE_EVENT_SCHEMA_VERSION,
  ADAPTIVE_MIN_SEQUENCE,
  ADAPTIVE_VECTOR_MAX,
  ADAPTIVE_VECTOR_MIN,
} from "./constants";
import { adaptiveModeSchema } from "./model";

/** READY-1 §4.1: most successes one COMMUNICATION_SUCCEEDED event may carry. */
export const MAX_COALESCED_SUCCESSES = 50;

const adaptiveScalarSchema = z.number().min(ADAPTIVE_VECTOR_MIN).max(ADAPTIVE_VECTOR_MAX);

export const adaptiveEventOriginSchema = z.enum(["ui", "system", "caregiver", "replay"]);
export type AdaptiveEventOrigin = z.infer<typeof adaptiveEventOriginSchema>;

export const adaptiveEventTypeSchema = z.enum([
  "BASELINE_INITIALIZED",
  "SESSION_STARTED",
  "COMMUNICATION_SUCCEEDED",
  "VOICE_PLAYBACK_REQUESTED",
  "PROMPT_STARTED",
  "PROMPT_COMPLETED",
  "GAME_STARTED",
  "GAME_COMPLETED",
  "MODE_SWITCH_REQUESTED",
  "REGULATION_ENTER_REQUESTED",
  "REGULATION_EXIT_REQUESTED",
  "BREAK_REQUESTED",
  "STOP_REQUESTED",
  "SENSORY_OVERLOAD_DETECTED",
  "STABILITY_SIGNAL_RECORDED",
  "BASELINE_RECONCILED",
]);
export type AdaptiveEventType = z.infer<typeof adaptiveEventTypeSchema>;

const commonAdaptiveEventFields = {
  eventId: z.string().min(8).max(128),
  childId: z.number().int().positive(),
  schemaVersion: z.literal(ADAPTIVE_EVENT_SCHEMA_VERSION),
  origin: adaptiveEventOriginSchema,
};

export const adaptiveEventEnvelopeSchema = z.discriminatedUnion("eventType", [
  z.object({
    ...commonAdaptiveEventFields,
    eventType: z.literal("BASELINE_INITIALIZED"),
    payload: z.object({}),
  }),
  z.object({
    ...commonAdaptiveEventFields,
    eventType: z.literal("SESSION_STARTED"),
    payload: z.object({}),
  }),
  z.object({
    ...commonAdaptiveEventFields,
    eventType: z.literal("COMMUNICATION_SUCCEEDED"),
    payload: z.object({
      modality: z.enum(["aac", "voice"]),
      /** READY-1 §4.1: successes the tablet grouped into this event (default 1); applied one after another. */
      count: z.number().int().min(1).max(MAX_COALESCED_SUCCESSES).optional(),
    }),
  }),
  z.object({
    ...commonAdaptiveEventFields,
    eventType: z.literal("VOICE_PLAYBACK_REQUESTED"),
    payload: z.object({
      provider: z.enum(["browser", "server"]),
    }),
  }),
  z.object({
    ...commonAdaptiveEventFields,
    eventType: z.literal("PROMPT_STARTED"),
    payload: z.object({
      promptKind: z.enum(["lesson", "assessment"]),
    }),
  }),
  z.object({
    ...commonAdaptiveEventFields,
    eventType: z.literal("PROMPT_COMPLETED"),
    payload: z.object({
      correct: z.boolean(),
      responseTimeMs: z.number().int().min(0).max(300_000),
    }),
  }),
  z.object({
    ...commonAdaptiveEventFields,
    eventType: z.literal("GAME_STARTED"),
    payload: z.object({}),
  }),
  z.object({
    ...commonAdaptiveEventFields,
    eventType: z.literal("GAME_COMPLETED"),
    payload: z.object({
      correct: z.boolean(),
      responseTimeMs: z.number().int().min(0).max(300_000).optional(),
    }),
  }),
  z.object({
    ...commonAdaptiveEventFields,
    eventType: z.literal("MODE_SWITCH_REQUESTED"),
    payload: z.object({
      mode: adaptiveModeSchema,
    }),
  }),
  z.object({
    ...commonAdaptiveEventFields,
    eventType: z.literal("REGULATION_ENTER_REQUESTED"),
    payload: z.object({}),
  }),
  z.object({
    ...commonAdaptiveEventFields,
    eventType: z.literal("REGULATION_EXIT_REQUESTED"),
    payload: z.object({}),
  }),
  z.object({
    ...commonAdaptiveEventFields,
    eventType: z.literal("BREAK_REQUESTED"),
    payload: z.object({
      source: z.enum(["talk", "learn", "play", "routine"]),
    }),
  }),
  z.object({
    ...commonAdaptiveEventFields,
    eventType: z.literal("STOP_REQUESTED"),
    payload: z.object({
      source: z.enum(["talk", "learn", "play", "routine"]),
    }),
  }),
  z.object({
    ...commonAdaptiveEventFields,
    eventType: z.literal("SENSORY_OVERLOAD_DETECTED"),
    payload: z.object({
      channel: z.enum(["sound", "visual", "haptic"]),
      intensity: adaptiveScalarSchema,
    }),
  }),
  z.object({
    ...commonAdaptiveEventFields,
    eventType: z.literal("STABILITY_SIGNAL_RECORDED"),
    payload: z.object({
      regulationStability: adaptiveScalarSchema.optional(),
      transitionReadiness: adaptiveScalarSchema.optional(),
      interactionTolerance: adaptiveScalarSchema.optional(),
    }),
  }),
  z.object({
    ...commonAdaptiveEventFields,
    eventType: z.literal("BASELINE_RECONCILED"),
    payload: z.object({}),
  }),
]);
export type AdaptiveEventEnvelope = z.infer<typeof adaptiveEventEnvelopeSchema>;

export const adaptiveEventRecordSchema = z.intersection(
  adaptiveEventEnvelopeSchema,
  z.object({
    sequenceNumber: z.number().int().min(ADAPTIVE_MIN_SEQUENCE),
    serverTimestampMs: z.number().int().min(0),
  }),
);
export type AdaptiveEventRecord = z.infer<typeof adaptiveEventRecordSchema>;

export function nextAdaptiveSequence(previousSequence: number | null | undefined): number {
  if (previousSequence == null) return ADAPTIVE_MIN_SEQUENCE + 1;
  return Math.max(ADAPTIVE_MIN_SEQUENCE + 1, previousSequence + 1);
}
