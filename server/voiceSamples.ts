/**
 * Stores reference audio for communication-board voice enrollment.
 * Disk when Postgres is configured; in-memory Map otherwise (dev / MemoryStorage parity).
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDatabaseConfigured } from "./db";

const MEMORY = new Map<number, { buffer: Buffer; mime: string }>();

const VOICE_DIR = join(process.cwd(), "uploads", "voice");

function extForMime(mime: string): string {
  if (mime.includes("webm")) return "webm";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("ogg")) return "ogg";
  return "m4a";
}

export function storeVoiceSample(childId: number, buffer: Buffer, mime: string): void {
  if (buffer.length > 6 * 1024 * 1024) {
    throw Object.assign(new Error("Voice sample too large (max 6 MB)"), { status: 400 });
  }
  if (isDatabaseConfigured) {
    mkdirSync(VOICE_DIR, { recursive: true });
    const ext = extForMime(mime);
    writeFileSync(join(VOICE_DIR, `${childId}.${ext}`), buffer);
  } else {
    MEMORY.set(childId, { buffer, mime });
  }
}

export function getVoiceSample(childId: number): { buffer: Buffer; mime: string } | undefined {
  if (isDatabaseConfigured) {
    const dir = VOICE_DIR;
    for (const ext of ["webm", "m4a", "wav", "ogg"]) {
      const p = join(dir, `${childId}.${ext}`);
      if (existsSync(p)) {
        const mime =
          ext === "webm"
            ? "audio/webm"
            : ext === "wav"
              ? "audio/wav"
              : ext === "ogg"
                ? "audio/ogg"
                : "audio/mp4";
        return { buffer: readFileSync(p), mime };
      }
    }
    return undefined;
  }
  return MEMORY.get(childId);
}


export function deleteVoiceSample(childId: number): void {
  if (isDatabaseConfigured) {
    for (const ext of ["webm", "m4a", "wav", "ogg"]) {
      const p = join(VOICE_DIR, `${childId}.${ext}`);
      if (existsSync(p)) rmSync(p, { force: true });
    }
    return;
  }
  MEMORY.delete(childId);
}
