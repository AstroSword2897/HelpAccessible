/**
 * Feature flag + singleton client for routing voice call sites through the
 * standalone voice-api service instead of this monolith's in-process code.
 * Default off: every call site this gates keeps its existing in-process
 * behavior verbatim until an operator sets VOICE_API_ENABLED, giving an
 * instant rollback path (unset the flag, no deploy required).
 */
import { VoiceApiClient } from "@shared/voiceApiClient";

function enabled(raw: string | undefined): boolean {
  return ["1", "true", "yes", "on"].includes(raw?.trim().toLowerCase() ?? "");
}

export function isVoiceApiEnabled(): boolean {
  return enabled(process.env.VOICE_API_ENABLED);
}

let client: VoiceApiClient | null = null;

export function getVoiceApiClient(): VoiceApiClient {
  if (!client) {
    const baseUrl = process.env.VOICE_API_URL?.trim();
    const token = process.env.VOICE_API_TOKEN?.trim();
    if (!baseUrl || !token) {
      throw new Error("VOICE_API_URL and VOICE_API_TOKEN are required when VOICE_API_ENABLED is set");
    }
    client = new VoiceApiClient(baseUrl, token);
  }
  return client;
}

/** Test-only: forces the next getVoiceApiClient() call to build a fresh client. */
export function __resetVoiceApiClientForTests(): void {
  client = null;
}
