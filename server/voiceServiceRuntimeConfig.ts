export type VoiceServiceConfig = { url: string; token: string };

let localVoiceService: VoiceServiceConfig | undefined;

/** Supplies auto-start credentials without rewriting environment variables loaded from .env. */
export function configureLocalVoiceService(config: VoiceServiceConfig | undefined): void {
  localVoiceService = config;
}

export function voiceServiceBaseUrl(): string | null {
  return localVoiceService?.url ?? process.env.VOICE_TTS_SERVICE_URL?.trim() ?? null;
}

export function voiceServiceToken(): string | null {
  return localVoiceService?.token ?? process.env.VOICE_SERVICE_TOKEN?.trim() ?? null;
}
