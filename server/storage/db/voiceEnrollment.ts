import type { CommunicationBoardSettings } from "@shared/schema";
import { voiceEnrollments, type InsertVoiceEnrollment } from "@shared/voiceSchema";
import { eq } from "drizzle-orm";
import { requireDatabase } from "../helpers";
import {
  isVoiceSchemaDualWriteEnabled,
  withVoiceShadow,
} from "./voiceDualWrite";

type EnrollmentSnapshot = Pick<
  InsertVoiceEnrollment,
  | "childId"
  | "caregiverConsentAt"
  | "enrollmentStatus"
  | "referenceAudioUrl"
  | "ttsMode"
  | "enrollmentId"
  | "enrollmentClipCount"
  | "defaultTone"
>;

const VALID_TONES = new Set([
  "neutral",
  "happy",
  "calm",
  "serious",
  "excited",
  "whisper",
  "warm",
  "playful",
] as const);

function parseConsentDate(value: string | undefined): Date | null {
  if (!value) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp) : null;
}

/**
 * Convert the legacy JSON voice block into the normalized schema-owned row.
 * Returning null means the profile has no voice state and its shadow is removed.
 */
export function buildVoiceEnrollmentSnapshot(
  childId: number,
  board: CommunicationBoardSettings | null | undefined,
): EnrollmentSnapshot | null {
  const voice = board?.voice;
  if (!voice) return null;

  const clipCount = voice.enrollmentClipCount;
  const enrollmentClipCount =
    Number.isInteger(clipCount) && clipCount! >= 1 && clipCount! <= 12
      ? clipCount!
      : null;
  const defaultTone =
    voice.defaultTone && VALID_TONES.has(voice.defaultTone)
      ? voice.defaultTone
      : null;

  return {
    childId,
    caregiverConsentAt: parseConsentDate(voice.caregiverConsentAt),
    enrollmentStatus:
      voice.enrollmentStatus === "uploaded" ? "uploaded" : "none",
    referenceAudioUrl: voice.referenceAudioUrl?.trim() || null,
    ttsMode:
      voice.ttsMode === "off" ||
      voice.ttsMode === "browser" ||
      voice.ttsMode === "server"
        ? voice.ttsMode
        : "browser",
    enrollmentId: voice.enrollmentId?.trim() || null,
    enrollmentClipCount,
    defaultTone,
  };
}

/** Keep the canonical object key with the schema-owned enrollment metadata. */
export async function setVoiceEnrollmentObjectKey(
  childId: number,
  referenceObjectKey: string | null,
): Promise<void> {
  if (!isVoiceSchemaDualWriteEnabled()) return;
  const database = requireDatabase();

  await withVoiceShadow("enrollments", "update", async () => {
    if (referenceObjectKey === null) {
      await database
        .update(voiceEnrollments)
        .set({ referenceObjectKey: null, updatedAt: new Date() })
        .where(eq(voiceEnrollments.childId, childId));
      return;
    }

    await database
      .insert(voiceEnrollments)
      .values({ childId, referenceObjectKey })
      .onConflictDoUpdate({
        target: voiceEnrollments.childId,
        set: { referenceObjectKey, updatedAt: new Date() },
      });
  });
}
