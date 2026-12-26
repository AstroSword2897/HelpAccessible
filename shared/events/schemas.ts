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
  "assessment.completed.v1",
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
  triggerPayload: z.record(z.string(), z.unknown()),
});

/** Domain scores on assessment.completed.v1 — no free-text / psychometrics. */
/** null = area not scored: too few answers in skill check v2 (docs/assessment/SKILL_CHECK_V2.md). */
export const assessmentCompletedV1DomainScoresSchema = z.object({
  communication: z.number().nullable(),
  social: z.number().nullable(),
  adaptive: z.number().nullable(),
  play: z.number().nullable(),
  physical: z.number().nullable().optional(),
  advanced: z.number().nullable().optional(),
});

export const assessmentCompletedV1PayloadSchema = z
  .object({
    skillAssessmentId: z.number().int().positive(),
    supportLevel: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    domainScores: assessmentCompletedV1DomainScoresSchema,
    completedAt: z.string().datetime(),
  })
  .strict();

const envelopeBase = {
  eventId: z.string().uuid(),
  occurredAt: z.string().datetime(),
  childId: z.number().int().positive(),
};

/** Invariant A / R9: reject θ, cutpoint, shadow* on assessment completed payloads. */
export function assertAssessmentCompletedNoShadowLeakage(value: unknown): void {
  if (value == null || typeof value !== "object") return;
  const walk = (node: unknown, path: string): void => {
    if (node == null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach((item, i) => walk(item, `${path}[${i}]`));
      return;
    }
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
      const lower = key.toLowerCase();
      if (lower === "theta" || lower === "cutpointversion" || lower === "cutpoint_version") {
        throw new Error(`assessment.completed.v1 forbids field ${path}.${key}`);
      }
      if (/^shadow/i.test(key)) {
        throw new Error(`assessment.completed.v1 forbids shadow field ${path}.${key}`);
      }
      walk(child, path ? `${path}.${key}` : key);
    }
  };
  walk(value, "");
}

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

export const assessmentCompletedV1Schema = z.object({
  type: z.literal("assessment.completed.v1"),
  ...envelopeBase,
  payload: assessmentCompletedV1PayloadSchema,
});

export const auxelEventSchema = z.discriminatedUnion("type", [
  communicationTapLoggedV1Schema,
  behaviorEventCreatedV1Schema,
  crisisFiredV1Schema,
  assessmentCompletedV1Schema,
]);

export type AuxelEvent = z.infer<typeof auxelEventSchema>;
export type CommunicationTapLoggedV1 = z.infer<typeof communicationTapLoggedV1Schema>;
export type BehaviorEventCreatedV1 = z.infer<typeof behaviorEventCreatedV1Schema>;
export type CrisisFiredV1 = z.infer<typeof crisisFiredV1Schema>;
export type AssessmentCompletedV1 = z.infer<typeof assessmentCompletedV1Schema>;

export function parseAuxelEvent(data: unknown): AuxelEvent {
  const parsed = auxelEventSchema.parse(data);
  if (parsed.type === "assessment.completed.v1") {
    assertAssessmentCompletedNoShadowLeakage(parsed);
  }
  return parsed;
}

export function safeParseAuxelEvent(data: unknown) {
  const result = auxelEventSchema.safeParse(data);
  if (!result.success) return result;
  if (result.data.type === "assessment.completed.v1") {
    try {
      assertAssessmentCompletedNoShadowLeakage(result.data);
    } catch (e) {
      return {
        success: false as const,
        error: e instanceof Error ? e : new Error(String(e)),
      };
    }
  }
  return result;
}
