import { z } from "zod";
import { PLAY_COMM_BANNED_FIELDS } from "./bannedFields";
import { NEUTRAL_STOP_OPTIONS } from "./types";

export const communicationModalitySchema = z.enum([
  "spoken",
  "aac_symbol",
  "typed",
  "photo",
  "gesture",
  "manual_sign",
  "object",
  "partner_assisted",
  "precomposed_phrase",
]);

export const messageSegmentAuthorSchema = z.enum(["child", "partner", "system_suggestion"]);

export const messageSegmentStatusSchema = z.enum([
  "draft",
  "unconfirmed",
  "confirmed",
  "rejected",
]);

export const communicationOutputModeSchema = z.enum([
  "visual",
  "speech_output",
  "both",
  "none",
]);

export const messageSegmentSchema = z
  .object({
    id: z.string().min(1).max(128),
    modality: communicationModalitySchema,
    content: z.string().max(2000).optional(),
    symbolIds: z.array(z.string().min(1).max(64)).max(40).optional(),
    mediaId: z.string().min(1).max(128).optional(),
    author: messageSegmentAuthorSchema,
    status: messageSegmentStatusSchema,
    confidence: z.number().min(0).max(1).optional(),
    contextTagIds: z.array(z.string().min(1).max(64)).max(32).optional(),
    capturedAt: z.string().min(1),
  })
  .strict();

export const communicationMessageSchema = z
  .object({
    id: z.string().min(1).max(128),
    childId: z.string().min(1).max(64),
    sessionId: z.string().min(1).max(128),
    deviceId: z.string().min(1).max(128),
    segments: z.array(messageSegmentSchema).min(1).max(50),
    childConfirmed: z.boolean(),
    outputMode: communicationOutputModeSchema,
    createdAt: z.string().min(1),
  })
  .strict()
  .superRefine((msg, ctx) => {
    for (const banned of PLAY_COMM_BANNED_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(msg, banned)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `banned field '${banned}' is not allowed on CommunicationMessage`,
        });
      }
    }
  });

export const neutralStopOptionSchema = z.enum(NEUTRAL_STOP_OPTIONS);

/** Send requires ≥1 child-authored confirmed segment. */
export function messageHasChildConfirmedSegment(
  segments: z.infer<typeof messageSegmentSchema>[],
): boolean {
  return segments.some((s) => s.author === "child" && s.status === "confirmed");
}

export type MessageSegmentInput = z.infer<typeof messageSegmentSchema>;
export type CommunicationMessageInput = z.infer<typeof communicationMessageSchema>;
