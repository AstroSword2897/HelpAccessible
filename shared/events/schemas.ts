import { z } from "zod";
import {
  behaviorEventSeveritySchema,
  crisisSeveritySchema,
  crisisTriggerTypeSchema,
} from "../schema";

/** Versioned domain event type strings published to Redis Streams / outbox. */
export const AUXEL_EVENT_TYPES = [
  "communication_tap.logged.v1",
  "behavior_event.created.v1",
  "crisis.fired.v1",
] as const;

export type AuxelEventType = (typeof AUXEL_EVENT_TYPES)[number];

export function isAuxelEventType(type: string): type is AuxelEventType {
  return (AUXEL_EVENT_TYPES as readonly string[]).includes(type);
}

export const communicationTapLoggedV1PayloadSchema = z.object({
  tabletEventId: z.number().int().positive(),
  clientEventId: z.string().min(1),
  boardId: z.string().min(1),
  tileId: z.string().min(1),
  speakText: z.string().optional(),
  tileKind: z.string().optional(),
  page: z.number().int().optional(),
});

export const behaviorEventCreatedV1PayloadSchema = z.object({
  behaviorEventId: z.number().int().positive(),
  severity: behaviorEventSeveritySchema,
  antecedent: z.string().min(1),
  /** Maps from DB column `behavior_events.behavior`. */
  observedBehavior: z.string().min(1),
  consequence: z.string().min(1),
});

export const crisisFiredV1PayloadSchema = z.object({
