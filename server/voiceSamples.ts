/**
 * Stores reference audio for communication-board voice enrollment.
 * Uses the shared object-store abstraction for durability; tests keep an in-memory fallback.
 */
import { getObjectStore } from "./objectStore";

const MEMORY = new Map<number, { buffer: Buffer; mime: string }>();

function extForMime(mime: string): string {
  if (mime.includes("webm")) return "webm";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("ogg")) return "ogg";
  return "m4a";
}

function objectKey(childId: number, ext: string): string {
  return `voice-samples/${childId}.${ext}`;
}

function useMemoryFallback(): boolean {
  return process.env.NODE_ENV === "test";
}

export async function storeVoiceSample(childId: number, buffer: Buffer, mime: string): Promise<void> {
  if (buffer.length > 6 * 1024 * 1024) {
    throw Object.assign(new Error("Voice sample too large (max 6 MB)"), { status: 400 });
  }
  if (useMemoryFallback()) {
    MEMORY.set(childId, { buffer, mime });
    return;
  }
  const objectStore = getObjectStore();
  const ext = extForMime(mime);
  await objectStore.putObject({
    key: objectKey(childId, ext),
    body: buffer,
    contentType: mime,
    metadata: { childId: String(childId), kind: "voice-sample" },
  });
}

export async function getVoiceSample(childId: number): Promise<{ buffer: Buffer; mime: string } | undefined> {
  if (useMemoryFallback()) {
    return MEMORY.get(childId);
  }

  const objectStore = getObjectStore();
  for (const ext of ["webm", "m4a", "wav", "ogg"]) {
    const object = await objectStore.getObject(objectKey(childId, ext));
    if (object) {
      return {
        buffer: object.body,
        mime:
          object.contentType ??
          (ext === "webm"
            ? "audio/webm"
            : ext === "wav"
              ? "audio/wav"
              : ext === "ogg"
                ? "audio/ogg"
                : "audio/mp4"),
      };
    }
  }
  return undefined;
}


export async function deleteVoiceSample(childId: number): Promise<void> {
  if (useMemoryFallback()) {
    MEMORY.delete(childId);
    return;
  }
  const objectStore = getObjectStore();
  await Promise.all(
    ["webm", "m4a", "wav", "ogg"].map((ext) => objectStore.deleteObject(objectKey(childId, ext))),
  );
}
