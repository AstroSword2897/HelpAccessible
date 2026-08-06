/**
 * Voice-owned reference-audio storage. Unlike server/voiceSamples.ts (which
 * still dual-writes the legacy key during the ADR 003 soak), this service
 * only ever reads/writes the namespaced voice/voice-samples/{childId}.{ext}
 * key and the voice.enrollments shadow row that tracks it.
 */
import { eq } from "drizzle-orm";
import { getObjectStore } from "@shared/objectStore";
import { voiceEnrollments } from "@shared/voiceSchema";
import { voiceDb, VoiceDatabaseUnavailableError } from "./db";

const AUDIO_EXTENSIONS = ["webm", "m4a", "wav", "ogg"] as const;
const MAX_SAMPLE_BYTES = 6 * 1024 * 1024;

function extForMime(mime: string): string {
  if (mime.includes("webm")) return "webm";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("ogg")) return "ogg";
  return "m4a";
}

function mimeForExtension(ext: string): string {
  return ext === "webm"
    ? "audio/webm"
    : ext === "wav"
      ? "audio/wav"
      : ext === "ogg"
        ? "audio/ogg"
        : "audio/mp4";
}

function objectKey(childId: number, ext: string): string {
  return `voice/voice-samples/${childId}.${ext}`;
}

async function setReferenceObjectKey(childId: number, key: string | null): Promise<void> {
  if (!voiceDb) throw new VoiceDatabaseUnavailableError();
  if (key === null) {
    await voiceDb
      .update(voiceEnrollments)
      .set({ referenceObjectKey: null, updatedAt: new Date() })
      .where(eq(voiceEnrollments.childId, childId));
    return;
  }
  await voiceDb
    .insert(voiceEnrollments)
    .values({ childId, referenceObjectKey: key })
    .onConflictDoUpdate({
      target: voiceEnrollments.childId,
      set: { referenceObjectKey: key, updatedAt: new Date() },
    });
}

export async function storeVoiceSample(childId: number, buffer: Buffer, mime: string): Promise<void> {
  if (buffer.length > MAX_SAMPLE_BYTES) {
    throw Object.assign(new Error("Voice sample too large (max 6 MB)"), { status: 400 });
  }
  const ext = extForMime(mime);
  const key = objectKey(childId, ext);
  const objectStore = getObjectStore();

  const staleKeys = AUDIO_EXTENSIONS.filter((candidate) => candidate !== ext).map((candidate) =>
    objectKey(childId, candidate),
  );
  await objectStore.putObject({
    key,
    body: buffer,
    contentType: mime,
    metadata: { childId: String(childId), kind: "voice-sample" },
  });
  await Promise.all(staleKeys.map((staleKey) => objectStore.deleteObject(staleKey)));
  await setReferenceObjectKey(childId, key);
}

export async function getVoiceSample(childId: number): Promise<{ buffer: Buffer; mime: string } | undefined> {
  const objectStore = getObjectStore();
  for (const ext of AUDIO_EXTENSIONS) {
    const object = await objectStore.getObject(objectKey(childId, ext));
    if (object) {
      return { buffer: object.body, mime: object.contentType ?? mimeForExtension(ext) };
    }
  }
  return undefined;
}

export async function deleteVoiceSample(childId: number): Promise<void> {
  const objectStore = getObjectStore();
  await Promise.all(AUDIO_EXTENSIONS.map((ext) => objectStore.deleteObject(objectKey(childId, ext))));
  await setReferenceObjectKey(childId, null);
}
