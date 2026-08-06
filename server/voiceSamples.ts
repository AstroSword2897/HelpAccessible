/**
 * Stores reference audio for communication-board voice enrollment.
 * Uses the shared object-store abstraction for durability; tests keep an in-memory fallback.
 */
import { getObjectStore } from "@shared/objectStore";
import type { ObjectStore, ObjectStoreObject } from "@shared/objectStore";
import { logger } from "./log";
import {
  recordVoiceObjectDualWriteAttempt,
  recordVoiceObjectReadFallback,
} from "./observability/metrics";
import { isVoiceObjectDualWriteEnabled } from "./storage/db/voiceDualWrite";
import { setVoiceEnrollmentObjectKey } from "./storage/db/voiceEnrollment";
import { getVoiceApiClient, isVoiceApiEnabled } from "./voiceApi";

const MEMORY = new Map<number, { buffer: Buffer; mime: string }>();
const AUDIO_EXTENSIONS = ["webm", "m4a", "wav", "ogg"] as const;

function extForMime(mime: string): string {
  if (mime.includes("webm")) return "webm";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("ogg")) return "ogg";
  return "m4a";
}

function legacyObjectKey(childId: number, ext: string): string {
  return `voice-samples/${childId}.${ext}`;
}

function namespacedObjectKey(childId: number, ext: string): string {
  return `voice/voice-samples/${childId}.${ext}`;
}

function useMemoryFallback(): boolean {
  return process.env.NODE_ENV === "test";
}

export async function storeVoiceSample(childId: number, buffer: Buffer, mime: string): Promise<void> {
  if (buffer.length > 6 * 1024 * 1024) {
    throw Object.assign(new Error("Voice sample too large (max 6 MB)"), { status: 400 });
  }
  if (isVoiceApiEnabled()) {
    await getVoiceApiClient().putSample(childId, buffer, mime);
    return;
  }
  if (useMemoryFallback()) {
    MEMORY.set(childId, { buffer, mime });
    return;
  }
  const objectStore = getObjectStore();
  const ext = extForMime(mime);
  const legacyKey = legacyObjectKey(childId, ext);
  const voiceKey = namespacedObjectKey(childId, ext);
  const object = {
    body: buffer,
    contentType: mime,
    metadata: { childId: String(childId), kind: "voice-sample" },
  };

  if (!isVoiceObjectDualWriteEnabled()) {
    await objectStore.putObject({ key: legacyKey, ...object });
    return;
  }

  const allKeys = [
    ...AUDIO_EXTENSIONS.map((candidate) => namespacedObjectKey(childId, candidate)),
    ...AUDIO_EXTENSIONS.map((candidate) => legacyObjectKey(childId, candidate)),
  ];
  const previous = await Promise.all(allKeys.map((key) => objectStore.getObject(key)));
  try {
    await objectStore.putObject({ key: legacyKey, ...object });
    await objectStore.putObject({ key: voiceKey, ...object });
    for (const key of allKeys) {
      if (key !== legacyKey && key !== voiceKey) await objectStore.deleteObject(key);
    }
    await setVoiceEnrollmentObjectKey(childId, voiceKey);
    recordVoiceObjectDualWriteAttempt({ operation: "store", status: "success" });
  } catch (error) {
    const compensation = await Promise.allSettled(
      allKeys.map((key, index) => restoreObject(objectStore, key, previous[index] ?? null)),
    );
    recordVoiceObjectDualWriteAttempt({ operation: "store", status: "failure" });
    logger.error(
      {
        event_type: "voice_object_dual_write",
        operation: "store",
        status: "failure",
        child_id: childId,
        compensation_failed: compensation.some((result) => result.status === "rejected"),
      },
      "voice object dual-write failed",
    );
    throw error;
  }
}

async function restoreObject(
  objectStore: ObjectStore,
  key: string,
  previous: ObjectStoreObject | null,
): Promise<void> {
  if (!previous) {
    await objectStore.deleteObject(key);
    return;
  }
  await objectStore.putObject({
    key,
    body: previous.body,
    contentType: previous.contentType,
    metadata: previous.metadata ?? undefined,
  });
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

async function readFromPrefix(
  childId: number,
  prefix: "voice-samples" | "voice/voice-samples",
): Promise<{ buffer: Buffer; mime: string } | undefined> {
  const objectStore = getObjectStore();
  for (const ext of AUDIO_EXTENSIONS) {
    const object = await objectStore.getObject(`${prefix}/${childId}.${ext}`);
    if (object) {
      return {
        buffer: object.body,
        mime: object.contentType ?? mimeForExtension(ext),
      };
    }
  }
  return undefined;
}

export async function getVoiceSample(childId: number): Promise<{ buffer: Buffer; mime: string } | undefined> {
  if (isVoiceApiEnabled()) {
    const sample = await getVoiceApiClient().getSample(childId);
    return sample ? { buffer: Buffer.from(sample.buffer), mime: sample.mime } : undefined;
  }
  if (useMemoryFallback()) {
    return MEMORY.get(childId);
  }

  const legacy = await readFromPrefix(childId, "voice-samples");
  if (legacy || !isVoiceObjectDualWriteEnabled()) return legacy;

  const fallback = await readFromPrefix(childId, "voice/voice-samples");
  if (fallback) recordVoiceObjectReadFallback();
  return fallback;
}


export async function deleteVoiceSample(childId: number): Promise<void> {
  if (isVoiceApiEnabled()) {
    await getVoiceApiClient().deleteSample(childId);
    return;
  }
  if (useMemoryFallback()) {
    MEMORY.delete(childId);
    return;
  }
  const objectStore = getObjectStore();
  const legacyKeys = AUDIO_EXTENSIONS.map((ext) =>
    legacyObjectKey(childId, ext),
  );
  if (!isVoiceObjectDualWriteEnabled()) {
    await Promise.all(legacyKeys.map((key) => objectStore.deleteObject(key)));
    return;
  }

  const voiceKeys = AUDIO_EXTENSIONS.map((ext) =>
    namespacedObjectKey(childId, ext),
  );
  const keys = [...voiceKeys, ...legacyKeys];
  const previous = await Promise.all(keys.map((key) => objectStore.getObject(key)));
  try {
    for (const key of keys) await objectStore.deleteObject(key);
    await setVoiceEnrollmentObjectKey(childId, null);
    recordVoiceObjectDualWriteAttempt({ operation: "delete", status: "success" });
  } catch (error) {
    const compensation = await Promise.allSettled(
      keys.map((key, index) => restoreObject(objectStore, key, previous[index] ?? null)),
    );
    recordVoiceObjectDualWriteAttempt({ operation: "delete", status: "failure" });
    logger.error(
      {
        event_type: "voice_object_dual_write",
        operation: "delete",
        status: "failure",
        child_id: childId,
        compensation_failed: compensation.some((result) => result.status === "rejected"),
      },
      "voice object dual-delete failed",
    );
    throw error;
  }
}
