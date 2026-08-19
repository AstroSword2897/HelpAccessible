import { VOICE_CLIPS_MAX_TOTAL_BYTES } from "@shared/routes";

export const DEFAULT_JSON_BODY_LIMIT = "100kb";

const VOICE_JSON_PATHS = new Set([
  "/api/communication/voice-enroll",
  "/api/communication/voice-sample",
]);

/** Base64-inflated ceiling for multi-clip voice enrollment, plus slack. */
export function voiceJsonBodyLimit(): string {
  return (
    process.env.VOICE_JSON_BODY_LIMIT ??
    `${Math.ceil((VOICE_CLIPS_MAX_TOTAL_BYTES * 4) / 3 / (1024 * 1024)) + 8}mb`
  );
}

export function jsonBodyLimitForPath(path: string): string {
  if (VOICE_JSON_PATHS.has(path)) return voiceJsonBodyLimit();
  return process.env.JSON_BODY_LIMIT ?? DEFAULT_JSON_BODY_LIMIT;
}

export function urlencodedBodyLimit(): string {
  return process.env.JSON_BODY_LIMIT ?? DEFAULT_JSON_BODY_LIMIT;
}
