import { isProductionRuntime } from "../storage";

/** Matches voice-service's MIN_SERVICE_TOKEN_LENGTH (voice-service/service_auth.py). */
const MIN_VOICE_SERVICE_TOKEN_LENGTH = 16;

/**
 * In production, a configured voice service must be called with its service token (VERIFY-2). Without
 * this the proxy sends unauthenticated requests (voiceServiceHeaders omits the header), and account
 * deletion's embedding deletes would fail on every try instead of the deploy failing at boot.
 */
export function assertVoiceServicePolicy(): void {
  if (!isProductionRuntime()) return;
  if (!process.env.VOICE_TTS_SERVICE_URL?.trim()) return;
  const token = process.env.VOICE_SERVICE_TOKEN?.trim() ?? "";
  if (!token) {
    throw new Error("VOICE_SERVICE_TOKEN is required in production when VOICE_TTS_SERVICE_URL is set.");
  }
  if (token.length < MIN_VOICE_SERVICE_TOKEN_LENGTH) {
    throw new Error(`VOICE_SERVICE_TOKEN must be at least ${MIN_VOICE_SERVICE_TOKEN_LENGTH} characters.`);
  }
}
