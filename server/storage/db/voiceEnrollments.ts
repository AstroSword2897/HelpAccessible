/** Server-only voice enrollment ids in Postgres (VERIFY-2). */
import { eq, sql } from "drizzle-orm";
import { voiceEnrollments } from "@shared/schema";
import { requireDatabase } from "../helpers";
import { InvalidVoiceEnrollmentIdError, isVoiceEnrollmentId } from "../../voiceEnrollmentId";

export async function getVoiceEnrollmentId(childId: number): Promise<string | null> {
  const database = requireDatabase();
  const [row] = await database
    .select({ enrollmentId: voiceEnrollments.enrollmentId })
    .from(voiceEnrollments)
    .where(eq(voiceEnrollments.childId, childId));
  return row?.enrollmentId ?? null;
}

export async function setVoiceEnrollmentId(childId: number, enrollmentId: string): Promise<void> {
  if (!isVoiceEnrollmentId(enrollmentId)) throw new InvalidVoiceEnrollmentIdError();
  const database = requireDatabase();
  await database
    .insert(voiceEnrollments)
    .values({ childId, enrollmentId })
    .onConflictDoUpdate({
      target: voiceEnrollments.childId,
      set: { enrollmentId, updatedAt: sql`now()` },
    });
}

export async function clearVoiceEnrollmentId(childId: number): Promise<void> {
  const database = requireDatabase();
  await database.delete(voiceEnrollments).where(eq(voiceEnrollments.childId, childId));
}
