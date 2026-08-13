import { z } from "zod";

export const VOICE_SERVICE_PATHS = {
  enroll: "/enroll",
  synthesize: "/synthesize",
  synthesizeStream: "/synthesize/stream",
  health: "/health",
  warmup: "/warmup",
} as const;

export const voiceHealthSchema = z.object({
  ok: z.boolean(),
  service: z.literal("auxel-voice"),
  version: z.string().min(1),
  device: z.string().min(1),
  cuda: z.boolean(),
  mps: z.boolean(),
  model_loaded: z.boolean(),
  active_device: z.string().min(1),
});

export const voiceWarmupSchema = z.object({
  ok: z.boolean(),
  model_loaded: z.boolean(),
  device: z.string().min(1),
});

export const voiceEnrollmentSchema = z.object({
  enrollment_id: z.string().min(1),
});

export type VoiceHealth = z.infer<typeof voiceHealthSchema>;
export type VoiceWarmup = z.infer<typeof voiceWarmupSchema>;
export type VoiceEnrollment = z.infer<typeof voiceEnrollmentSchema>;

export type VoiceReferenceClip = {
  audio: Blob;
  filename: string;
};

export type VoiceProsody = {
  speed?: number;
  temperature?: number;
  lengthPenalty?: number;
  repetitionPenalty?: number;
  topK?: number;
  topP?: number;
  emotion?: string;
};

type EnrollmentReference = {
  enrollmentId: string;
  speakerWav?: never;
  speakerFilename?: never;
};

type AudioReference = {
  enrollmentId?: never;
  speakerWav: Blob;
  speakerFilename: string;
};

export type VoiceSynthesisInput = {
  text: string;
  language?: string;
  prosody?: VoiceProsody;
  /** Background per-user GPT fine-tune id, when available — preferred over zero-shot cloning. */
  finetuneId?: string;
} & (EnrollmentReference | AudioReference);

export type VoiceAudio = {
  bytes: Uint8Array;
  contentType: string;
};

export type VoiceAudioStream = {
  body: ReadableStream<Uint8Array>;
  contentType: string;
};

type FetchLike = typeof fetch;

export class VoiceServiceError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly path: string,
  ) {
    super(message);
    this.name = "VoiceServiceError";
  }
}

function normalizeBaseUrl(baseUrl: string): string {
  const normalized = baseUrl.trim().replace(/\/+$/, "");
  if (!normalized) throw new Error("Voice service base URL is required");
  return normalized;
}

function appendProsody(form: FormData, prosody: VoiceProsody | undefined): void {
  if (!prosody) return;
  const values: Array<[string, string | number | undefined]> = [
    ["speed", prosody.speed],
    ["temperature", prosody.temperature],
    ["length_penalty", prosody.lengthPenalty],
    ["repetition_penalty", prosody.repetitionPenalty],
    ["top_k", prosody.topK],
    ["top_p", prosody.topP],
    ["emotion", prosody.emotion],
  ];
  for (const [key, value] of values) {
    if (value !== undefined) form.append(key, String(value));
  }
}

async function errorMessage(response: Response): Promise<string> {
  const fallback = `Voice service returned ${response.status}`;
  const text = await response.text();
  if (!text) return fallback;
  try {
    const payload = JSON.parse(text) as { detail?: unknown };
    if (typeof payload.detail === "string") return payload.detail;
    if (payload.detail !== undefined) return JSON.stringify(payload.detail);
  } catch {
    // Non-JSON upstream errors are still useful when safely bounded.
  }
  return text.slice(0, 500);
}

function synthesisForm(input: VoiceSynthesisInput): FormData {
  const text = input.text.trim();
  if (!text || text.length > 500) {
    throw new Error("Voice synthesis text must contain 1 to 500 characters");
  }

  const form = new FormData();
  form.append("text", text);
  if (input.enrollmentId !== undefined) {
    if (!input.enrollmentId.trim()) throw new Error("Enrollment ID cannot be empty");
    form.append("enrollment_id", input.enrollmentId);
  } else {
    form.append("speaker_wav", input.speakerWav, input.speakerFilename);
  }
  if (input.finetuneId) form.append("finetune_id", input.finetuneId);
  appendProsody(form, input.prosody);
  return form;
}

export class VoiceServiceClient {
  private readonly baseUrl: string;

  /**
   * extraHeaders is merged into every request (e.g. an Authorization bearer
   * token when baseUrl points at voice-api rather than the Python service
   * directly, which has no auth). Omit it and requests are sent exactly as
   * before this option existed.
   */
  constructor(
    baseUrl: string,
    private readonly fetchImpl: FetchLike = fetch,
    private readonly extraHeaders?: Record<string, string>,
  ) {
    this.baseUrl = normalizeBaseUrl(baseUrl);
  }

  private async request(path: string, init?: RequestInit): Promise<Response> {
    const requestInit = this.extraHeaders
      ? { ...init, headers: { ...this.extraHeaders, ...(init?.headers as Record<string, string> | undefined) } }
      : init;
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, requestInit);
    if (!response.ok) {
      throw new VoiceServiceError(await errorMessage(response), response.status, path);
    }
    return response;
  }

  async health(): Promise<VoiceHealth> {
    const response = await this.request(VOICE_SERVICE_PATHS.health);
    return voiceHealthSchema.parse(await response.json());
  }

  async warmup(): Promise<VoiceWarmup> {
    const response = await this.request(VOICE_SERVICE_PATHS.warmup, { method: "POST" });
    return voiceWarmupSchema.parse(await response.json());
  }

  async enroll(clips: readonly VoiceReferenceClip[]): Promise<VoiceEnrollment> {
    if (clips.length < 1 || clips.length > 12) {
      throw new Error("Voice enrollment requires between 1 and 12 clips");
    }
    const form = new FormData();
    for (const clip of clips) form.append("speaker_wav", clip.audio, clip.filename);
    const response = await this.request(VOICE_SERVICE_PATHS.enroll, {
      method: "POST",
      body: form,
    });
    return voiceEnrollmentSchema.parse(await response.json());
  }

  async synthesize(input: VoiceSynthesisInput): Promise<VoiceAudio> {
    const response = await this.request(VOICE_SERVICE_PATHS.synthesize, {
      method: "POST",
      body: synthesisForm(input),
    });
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      contentType: response.headers.get("content-type") ?? "audio/wav",
    };
  }

  async synthesizeStream(input: VoiceSynthesisInput): Promise<VoiceAudioStream> {
    const response = await this.request(VOICE_SERVICE_PATHS.synthesizeStream, {
      method: "POST",
      body: synthesisForm(input),
    });
    if (!response.body) {
      throw new VoiceServiceError(
        "Voice service returned an empty stream",
        502,
        VOICE_SERVICE_PATHS.synthesizeStream,
      );
    }
    return {
      body: response.body,
      contentType: response.headers.get("content-type") ?? "application/octet-stream",
    };
  }
}
