import { z } from "zod";
import {
  crisisSeveritySchema,
  crisisStatusSchema,
  crisisTriggerTypeSchema,
} from "../schema";
import { passwordSchema } from "../passwordPolicy";

const isoDateTimeStr = z.string().datetime({ offset: true });
const isoDateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const VERSION_INVITE = "1.0.0";
export const VERSION_THERAPIST_SUMMARY = "1.0.0";
export const VERSION_CRISIS = "1.0.0";

export const sendInviteBodySchema = z
  .object({
    childId: z.number().int().positive(),
    email: z.string().email().toLowerCase(),
    expiresInDays: z.number().int().min(1).max(30).default(3),
    accessExpiresInDays: z.number().int().min(1).max(365).optional(),
  })
  .strict();

export const sendInviteResponseSchema = z.object({
  schemaVersion: z.literal(VERSION_INVITE),
  inviteId: z.number().int().positive(),
  inviteeEmail: z.string().email(),
  expiresAt: isoDateTimeStr,
  status: z.literal("pending"),
});

export const acceptInviteBodySchema = z
  .object({
    token: z.string().length(48).regex(/^[0-9a-f]+$/),
    displayName: z.string().trim().min(1).max(100).optional(),
    displayTitle: z.string().trim().max(50).optional(),
    organization: z.string().trim().max(100).optional(),
    /** Required only when the invite creates a new therapist account (enforced in the handler). */
    password: passwordSchema.optional(),
  })
  .strict();

/**
 * Caregiver-facing invite list item. An explicit allowlist: the invite token (and its hash) is a
 * bearer credential for accepting the invite and must never be serialized back to anyone.
 */
export const therapistInviteListItemSchema = z.object({
  id: z.number().int().positive(),
  childId: z.number().int().positive(),
  inviteeEmail: z.string(),
  therapistId: z.number().int().positive().nullish(),
  status: z.string(),
  createdAt: z.coerce.date(),
  expiresAt: z.coerce.date(),
  acceptedAt: z.coerce.date().nullish(),
  revokedAt: z.coerce.date().nullish(),
});

export const acceptInviteResponseSchema = z.object({
  schemaVersion: z.literal(VERSION_INVITE),
  therapistId: z.number().int().positive(),
  childId: z.number().int().positive(),
  linkId: z.number().int().positive(),
  grantedAt: isoDateTimeStr,
  expiresAt: isoDateTimeStr.nullable(),
});

export const therapistChildListItemSchema = z.object({
  childId: z.number().int().positive(),
  displayName: z.string(),
  grantedAt: isoDateTimeStr,
  expiresAt: isoDateTimeStr.nullable(),
});

export const therapistChildrenResponseSchema = z.object({
  schemaVersion: z.literal(VERSION_THERAPIST_SUMMARY),
  children: z.array(therapistChildListItemSchema),
});

const weekBucketSchema = z.object({
  weekStart: isoDateString,
  weekEnd: isoDateString,
  abcCount: z.number().int().nonnegative(),
  highCount: z.number().int().nonnegative(),
});

export const therapistSummaryResponseSchema = z.object({
  schemaVersion: z.literal(VERSION_THERAPIST_SUMMARY),
  childId: z.number().int().positive(),
  computedAt: isoDateTimeStr,
  accessGrantedAt: isoDateTimeStr,
  accessExpiresAt: isoDateTimeStr.nullable(),
  childProfile: z.object({
    displayName: z.string(),
    ageMonths: z.number().int().nonnegative().nullable(),
    spectrumProfile: z.string().nullable(),
  }),
  activePatterns: z.array(
    z.object({
      patternId: z.string(),
      severity: z.enum(["info", "watch", "action"]),
      confidence: z.number().min(0).max(1),
      title: z.string(),
      summary: z.string(),
      firstSeenAt: isoDateTimeStr.nullable(),
    }),
  ),
  carePlanItems: z.array(
    z.object({
      id: z.number(),
      goalText: z.string(),
      status: z.string(),
      source: z.string(),
      interventionId: z.string().nullable(),
      appliedAt: isoDateTimeStr.nullable(),
      reviewDate: isoDateString.nullable(),
    }),
  ),
  adherence28d: z.object({
    rate: z.number().min(0).max(1),
    completedCount: z.number().int(),
    recommendedCount: z.number().int(),
    dataQualityNote: z.string().nullable(),
  }),
  frequencyTrend: z.object({
    weeks: z.array(weekBucketSchema),
    direction: z.enum(["rising", "falling", "stable", "insufficient_data"]),
    sufficientData: z.boolean(),
  }),
  openCrisisEvents: z.array(
    z.object({
      id: z.number(),
      triggerType: crisisTriggerTypeSchema,
      severity: crisisSeveritySchema,
      firedAt: isoDateTimeStr,
      status: z.enum(["open", "acknowledged", "escalated"]),
      title: z.string(),
      description: z.string(),
    }),
  ),
  latestAssessmentSummary: z.string().nullable(),
});

export const therapistExportResponseSchema = z.object({
  schemaVersion: z.literal("1.0.0"),
  exportedAt: isoDateTimeStr,
  exportedBy: z.object({ therapistId: z.number(), displayName: z.string() }),
  child: z.object({ displayName: z.string(), ageMonths: z.number().nullable() }),
  windowDays: z.number().default(28),
  activePatterns: z.array(
    z.object({
      patternId: z.string(),
      severity: z.string(),
      title: z.string(),
      summary: z.string(),
      evidence: z.object({
        count: z.number().optional(),
        threshold: z.union([z.number(), z.string()]).optional(),
        windowDays: z.number(),
      }),
    }),
  ),
  carePlanItems: z.array(
    z.object({
      goalText: z.string(),
      status: z.string(),
      source: z.string(),
      appliedAt: isoDateTimeStr.nullable(),
      reviewDate: isoDateString.nullable(),
    }),
  ),
  abcEvents: z
    .array(
      z.object({
        occurredAt: isoDateTimeStr,
        antecedent: z.string(),
        behavior: z.string(),
        consequence: z.string(),
        severity: z.string(),
        contextTags: z.array(z.string()),
      }),
    )
    .max(200),
  adherence28d: z.object({
    rate: z.number(),
    completedCount: z.number(),
    recommendedCount: z.number(),
  }),
  completions: z
    .array(
      z.object({
        interventionId: z.string(),
        title: z.string(),
        completedAt: isoDateTimeStr,
        source: z.enum(["manual", "inferred"]),
      }),
    )
    .max(100),
  sessionSummary: z.object({
    totalSessions: z.number(),
    avgDurationMins: z.number().nullable(),
    communicationTaps: z.number(),
    regulationRequests: z.number(),
  }),
});

export const sosBodySchema = z
  .object({
    childId: z.number().int().positive().optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const crisisDeliverySummarySchema = z.object({
  inApp: z.enum(["pending", "delivered"]),
  // not_sent: the recipient has an address but no email was queued (a synthetic household); never shown as "sending".
  email: z.enum(["pending", "delivered", "failed", "failed_permanent", "not_configured", "not_sent"]),
});

export const crisisEventSchema = z.object({
  id: z.number().int().positive(),
  childId: z.number().int().positive(),
  triggerType: crisisTriggerTypeSchema,
  severity: crisisSeveritySchema,
  status: crisisStatusSchema,
  triggerPayload: z.record(z.string(), z.unknown()),
  firedAt: isoDateTimeStr,
  acknowledgedAt: isoDateTimeStr.nullable(),
  escalatedAt: isoDateTimeStr.nullable(),
  resolvedAt: isoDateTimeStr.nullable(),
  resolutionNote: z.string().nullable(),
  title: z.string(),
  description: z.string(),
  deliverySummary: crisisDeliverySummarySchema.optional(),
});

export const crisisEventListResponseSchema = z.object({
  schemaVersion: z.literal(VERSION_CRISIS),
  childId: z.number().int().positive(),
  open: z.array(crisisEventSchema),
  recent: z.array(crisisEventSchema).max(10),
});

export const crisisHealthResponseSchema = z.object({
  schemaVersion: z.literal(VERSION_CRISIS),
  childId: z.number().int().positive(),
  checkedAt: isoDateTimeStr,
  status: z.enum(["ok", "needs_attention", "action_required"]),
  checks: z.array(
    z.object({
      name: z.string(),
      status: z.enum(["ok", "warning", "critical"]),
      message: z.string(),
      details: z.record(z.string(), z.unknown()).optional(),
    }),
  ),
  openEvents: z.object({
    total: z.number().int().nonnegative(),
    critical: z.number().int().nonnegative(),
    byStatus: z.record(z.string(), z.number().int().nonnegative()),
  }),
  deliveries: z.object({
    pending: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    failedPermanent: z.number().int().nonnegative(),
  }),
  signalSnapshots: z.object({
    count: z.number().int().nonnegative(),
    latestCapturedAt: isoDateTimeStr.nullable(),
    latestAgeHours: z.number().nullable(),
  }),
  activeSuppressions: z.array(
    z.object({
      triggerType: crisisTriggerTypeSchema,
      suppressedUntil: isoDateTimeStr,
    }),
  ),
  evaluation: z.object({
    triggeredCount: z.number().int().nonnegative(),
    suppressedCount: z.number().int().nonnegative(),
    evaluated: z.array(
      z.object({
        triggerType: crisisTriggerTypeSchema,
        checked: z.boolean(),
        reason: z.string(),
      }),
    ),
  }),
});

export const acknowledgeBodySchema = z.object({ note: z.string().trim().max(500).optional() }).strict();
export const escalateBodySchema = z
  .object({
    handoffTo: z.string().trim().min(1).max(100),
    handoffNote: z.string().trim().max(1000).optional(),
    contactInfo: z.string().trim().max(200).optional(),
  })
  .strict();
export const resolveBodySchema = z.object({ resolutionNote: z.string().trim().max(1000).optional() }).strict();

export const crisisTransitionResponseSchema = z.object({
  schemaVersion: z.literal(VERSION_CRISIS),
  eventId: z.number().int().positive(),
  previousStatus: crisisStatusSchema,
  newStatus: crisisStatusSchema,
  transitionedAt: isoDateTimeStr,
  transitionedBy: z.number().int().positive(),
  suppressedUntil: isoDateTimeStr.nullable(),
});
