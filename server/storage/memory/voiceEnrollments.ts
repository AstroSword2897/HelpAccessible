/** Server-only voice enrollment ids held by MemoryStorage (tests and no-database mode; VERIFY-2). */
import { InvalidVoiceEnrollmentIdError, isVoiceEnrollmentId } from "../../voiceEnrollmentId";

/** The part of MemoryStorage these functions use. */
type VoiceEnrollmentMemory = { voiceEnrollmentIds: Map<number, string> };

export async function getVoiceEnrollmentId(store: VoiceEnrollmentMemory, childId: number): Promise<string | null> {
  return store.voiceEnrollmentIds.get(childId) ?? null;
}

export async function setVoiceEnrollmentId(store: VoiceEnrollmentMemory, childId: number, enrollmentId: string): Promise<void> {
  if (!isVoiceEnrollmentId(enrollmentId)) throw new InvalidVoiceEnrollmentIdError();
  store.voiceEnrollmentIds = new Map(store.voiceEnrollmentIds).set(childId, enrollmentId);
}

export async function clearVoiceEnrollmentId(store: VoiceEnrollmentMemory, childId: number): Promise<void> {
  const next = new Map(store.voiceEnrollmentIds);
  next.delete(childId);
  store.voiceEnrollmentIds = next;
}
