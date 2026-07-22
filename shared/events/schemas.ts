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
  crisisEventId: z.number().int().positive(),
  triggerType: crisisTriggerTypeSchema,
  severity: crisisSeveritySchema,
  triggerPayload: z.record(z.unknown()),
});

const envelopeBase = {
  eventId: z.string().uuid(),
  occurredAt: z.string().datetime(),
  childId: z.number().int().positive(),
};

export const communicationTapLoggedV1Schema = z.object({
  type: z.literal("communication_tap.logged.v1"),
  ...envelopeBase,
  payload: communicationTapLoggedV1PayloadSchema,
});

export const behaviorEventCreatedV1Schema = z.object({
  type: z.literal("behavior_event.created.v1"),
  ...envelopeBase,
  payload: behaviorEventCreatedV1PayloadSchema,
});

export const crisisFiredV1Schema = z.object({
  type: z.literal("crisis.fired.v1"),
  ...envelopeBase,
  payload: crisisFiredV1PayloadSchema,
});

export const auxelEventSchema = z.discriminatedUnion("type", [
  communicationTapLoggedV1Schema,
  behaviorEventCreatedV1Schema,
  crisisFiredV1Schema,
]);

export type AuxelEvent = z.infer<typeof auxelEventSchema>;
export type CommunicationTapLoggedV1 = z.infer<typeof communicationTapLoggedV1Schema>;
export type BehaviorEventCreatedV1 = z.infer<typeof behaviorEventCreatedV1Schema>;
export type CrisisFiredV1 = z.infer<typeof crisisFiredV1Schema>;

export function parseAuxelEvent(data: unknown): AuxelEvent {
  return auxelEventSchema.parse(data);
}

export function safeParseAuxelEvent(data: unknown) {
  return auxelEventSchema.safeParse(data);
}
