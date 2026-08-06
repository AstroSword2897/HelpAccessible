/**
 * Typed client for the standalone voice-api service (voice-api/), used by
 * the monolith once VOICE_API_ENABLED routes a call site through it instead
 * of the equivalent in-process code. TTS operations (health/warmup/enroll/
 * synthesize) reuse VoiceServiceClient as-is, since voice-api mirrors the
 * Python service's wire contract byte-for-byte at those paths — only the
 * base URL and an added bearer token differ. The sample/telemetry/
 * pronunciation operations below have no monolith-facing equivalent client
 * before this file; they call voice-api's /internal/* routes directly.
 */
import type {
  VoiceTelemetryProvider,
  VoiceSystemComponent,
  VoiceSystemEventType,
  VoiceUsageEventType,
} from "./schema";
import type { PronunciationCategory, PronunciationSource } from "./pronunciation/types";
import {
  VoiceServiceClient,
  type VoiceAudio,
  type VoiceAudioStream,
  type VoiceEnrollment,
  type VoiceHealth,
  type VoiceReferenceClip,
  type VoiceSynthesisInput,
  type VoiceWarmup,
} from "./voiceServiceClient";

export type VoiceApiSample = { buffer: Uint8Array; mime: string };

export type VoiceApiUsageEventInput = {
  childId: number;
  eventType: VoiceUsageEventType;
  provider: VoiceTelemetryProvider;
  uiActionId?: string;
  latencyMs?: number;
  failureCode?: string;
};

export type VoiceApiSystemEventInput = {
  component: VoiceSystemComponent;
  eventType: VoiceSystemEventType;
  provider: VoiceTelemetryProvider;
  latencyMs?: number;
  statusCode?: number;
  failureCode?: string;
};

export type VoiceApiPronunciationOverride = {
  id: number;
  childId: number | null;
  term: string;
  spoken: string;
  category: PronunciationCategory;
  verified: boolean;
  source: PronunciationSource;
};

export type VoiceApiPronunciationUpsertInput = {
  childId: number | null;
  term: string;
  spoken: string;
  category?: PronunciationCategory;
  verified?: boolean;
  source?: PronunciationSource;
};

type FetchLike = typeof fetch;

export class VoiceApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly path: string,
  ) {
    super(message);
    this.name = "VoiceApiError";
  }
}

function normalizeBaseUrl(baseUrl: string): string {
  const normalized = baseUrl.trim().replace(/\/+$/, "");
  if (!normalized) throw new Error("Voice API base URL is required");
  return normalized;
}

async function errorMessage(response: Response): Promise<string> {
  const text = await response.text().catch(() => "");
  return text.slice(0, 500) || `voice-api returned ${response.status}`;
}

export class VoiceApiClient {
  private readonly baseUrl: string;
  private readonly headers: Record<string, string>;
  private readonly ttsClient: VoiceServiceClient;

  constructor(baseUrl: string, token: string, private readonly fetchImpl: FetchLike = fetch) {
    this.baseUrl = normalizeBaseUrl(baseUrl);
    this.headers = { authorization: `Bearer ${token}` };
    this.ttsClient = new VoiceServiceClient(this.baseUrl, fetchImpl, this.headers);
  }

  health(): Promise<VoiceHealth> {
    return this.ttsClient.health();
  }

  warmup(): Promise<VoiceWarmup> {
    return this.ttsClient.warmup();
  }

  enroll(clips: readonly VoiceReferenceClip[]): Promise<VoiceEnrollment> {
    return this.ttsClient.enroll(clips);
  }

  synthesize(input: VoiceSynthesisInput): Promise<VoiceAudio> {
    return this.ttsClient.synthesize(input);
  }

  synthesizeStream(input: VoiceSynthesisInput): Promise<VoiceAudioStream> {
    return this.ttsClient.synthesizeStream(input);
  }

  private async request(path: string, init?: RequestInit): Promise<Response> {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers: { ...this.headers, ...(init?.headers as Record<string, string> | undefined) },
    });
    if (!response.ok) {
      throw new VoiceApiError(await errorMessage(response), response.status, path);
    }
    return response;
  }

  async getSample(childId: number): Promise<VoiceApiSample | null> {
    const path = `/internal/samples/${childId}`;
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, { headers: this.headers });
    if (response.status === 404) return null;
    if (!response.ok) throw new VoiceApiError(await errorMessage(response), response.status, path);
    return {
      buffer: new Uint8Array(await response.arrayBuffer()),
      mime: response.headers.get("content-type") ?? "application/octet-stream",
    };
  }

  async putSample(childId: number, body: Uint8Array, mime: string): Promise<void> {
    await this.request(`/internal/samples/${childId}`, {
      method: "PUT",
      headers: { "content-type": mime },
      body,
    });
  }

  async deleteSample(childId: number): Promise<void> {
    await this.request(`/internal/samples/${childId}`, { method: "DELETE" });
  }

  async recordUsageEvent(
    input: VoiceApiUsageEventInput,
  ): Promise<{ ok: true } | { ok: false; reason: "consent_required" }> {
    const response = await this.request("/internal/telemetry/usage-events", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    return response.json();
  }

  async recordSystemEvent(input: VoiceApiSystemEventInput): Promise<void> {
    await this.request("/internal/telemetry/system-events", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
  }

  async listPronunciationOverrides(childId?: number | null): Promise<VoiceApiPronunciationOverride[]> {
    const query = childId != null ? `?childId=${childId}` : "";
    const response = await this.request(`/internal/pronunciation-overrides${query}`);
    return response.json();
  }

  async upsertPronunciationOverride(
    input: VoiceApiPronunciationUpsertInput,
  ): Promise<VoiceApiPronunciationOverride> {
    const response = await this.request("/internal/pronunciation-overrides", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    return response.json();
  }

  async deletePronunciationOverride(id: number, childId: number): Promise<boolean> {
    const path = `/internal/pronunciation-overrides/${id}?childId=${childId}`;
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: "DELETE",
      headers: this.headers,
    });
    if (response.status === 404) return false;
    if (!response.ok) throw new VoiceApiError(await errorMessage(response), response.status, path);
    return true;
  }
}
