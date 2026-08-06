export type VoiceApiConfig = {
  host: string;
  port: number;
  token: string;
  upstreamUrl: string;
  upstreamTimeoutMs: number;
};

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function positiveInteger(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

export function loadVoiceApiConfig(): VoiceApiConfig {
  return {
    host: process.env.VOICE_API_HOST?.trim() || "127.0.0.1",
    port: positiveInteger("VOICE_API_PORT", 8090),
    token: required("VOICE_API_TOKEN"),
    upstreamUrl: required("VOICE_TTS_SERVICE_URL").replace(/\/+$/, ""),
    upstreamTimeoutMs: positiveInteger("VOICE_API_UPSTREAM_TIMEOUT_MS", 120_000),
  };
}
