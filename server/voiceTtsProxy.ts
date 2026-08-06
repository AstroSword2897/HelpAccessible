/**
 * Proxies TTS requests to an external Python voice service (e.g. Coqui XTTS).
 * Set VOICE_TTS_SERVICE_URL to the base URL (no trailing slash required).
 */
import { Readable } from "node:stream";
import { z } from "zod";
import { getVoiceSample } from "./voiceSamples";
import type { VoiceEnrollInput, VoiceSpeakInput } from "@shared/routes";
import { storage } from "./storage";
import { recordSystemVoiceEvent } from "./voiceTelemetry";
import { getVoiceApiClient, isVoiceApiEnabled } from "./voiceApi";
import { recordVoiceEnrollmentAttempt } from "./observability/metrics";
import { VoiceApiError } from "@shared/voiceApiClient";
import { VoiceServiceError, type VoiceReferenceClip, type VoiceSynthesisInput } from "@shared/voiceServiceClient";

const MAX_TEXT = 500;

function extForMime(mime: string): string {
  if (mime.includes("webm")) return "webm";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("ogg")) return "ogg";
  return "m4a";
}

function voiceApiErrorToResult(error: unknown): { error: string; status: number } {
  if (error instanceof VoiceServiceError || error instanceof VoiceApiError) {
    return { error: error.message, status: error.status };
  }
  return { error: error instanceof Error ? error.message : "voice-api request failed", status: 502 };
}

async function buildVoiceApiSynthesisInput(
  childId: number,
  input: VoiceSpeakInput,
  enrollmentId?: string | null,
): Promise<VoiceSynthesisInput | { error: string; status: number }> {
  const text = input.text.trim();
  if (!text || text.length > MAX_TEXT) {
    return { error: "Invalid text.", status: 400 };
  }
  const prosody = {
    speed: input.speed,
    temperature: input.temperature,
    lengthPenalty: input.lengthPenalty,
    repetitionPenalty: input.repetitionPenalty,
    topK: input.topK,
    topP: input.topP,
    emotion: input.emotion,
  };
  if (enrollmentId) {
    return { text, enrollmentId, prosody };
  }
  const sample = await getVoiceSample(childId);
  if (!sample) {
    return {
      error: "No voice sample enrolled. Use the Voice Enrollment wizard in Configuration.",
      status: 400,
    };
  }
  return {
    text,
    speakerWav: new Blob([sample.buffer], { type: sample.mime }),
    speakerFilename: `speaker.${extForMime(sample.mime)}`,
    prosody,
  };
}

function appendProsodyFields(form: FormData, input: VoiceSpeakInput): void {
  if (input.speed != null) form.append("speed", String(input.speed));
  if (input.temperature != null) form.append("temperature", String(input.temperature));
  if (input.lengthPenalty != null) form.append("length_penalty", String(input.lengthPenalty));
  if (input.repetitionPenalty != null) form.append("repetition_penalty", String(input.repetitionPenalty));
  if (input.topK != null) form.append("top_k", String(input.topK));
  if (input.topP != null) form.append("top_p", String(input.topP));
  if (input.emotion != null) form.append("emotion", input.emotion);
}

async function buildSynthesisForm(
  childId: number,
  input: VoiceSpeakInput,
  enrollmentId?: string | null,
): Promise<FormData | { error: string; status: number }> {
  const text = input.text.trim();
  if (!text || text.length > MAX_TEXT) {
    return { error: "Invalid text.", status: 400 };
  }

  const form = new FormData();
  form.append("text", text);
  appendProsodyFields(form, input);

  if (enrollmentId) {
    form.append("enrollment_id", enrollmentId);
    return form;
  }

  const sample = await getVoiceSample(childId);
  if (!sample) {
    return {
      error: "No voice sample enrolled. Use the Voice Enrollment wizard in Configuration.",
      status: 400,
    };
  }
  const ext =
    sample.mime.includes("webm") ? "webm" : sample.mime.includes("wav") ? "wav" : sample.mime.includes("ogg") ? "ogg" : "bin";
  form.append("speaker_wav", new Blob([sample.buffer], { type: sample.mime }), `speaker.${ext}`);
  return form;
}

export async function proxyVoiceEnroll(
  args: { childId: number } & VoiceEnrollInput,
): Promise<{ enrollmentId: string; clipCount: number } | { error: string; status: number }> {
  if (isVoiceApiEnabled()) {
    const clips: VoiceReferenceClip[] = args.clips.map((clip) => ({
      audio: new Blob([Buffer.from(clip.audioBase64, "base64")], { type: clip.mimeType }),
      filename: `clip.${extForMime(clip.mimeType)}`,
    }));
    try {
      const result = await getVoiceApiClient().enroll(clips);
      recordVoiceEnrollmentAttempt("success");
      return { enrollmentId: result.enrollment_id, clipCount: args.clips.length };
    } catch (error) {
      await recordSystemVoiceEvent(storage, {
        component: "node_proxy",
        eventType: "upstream_failed",
        provider: "server",
        failureCode: "enroll_fetch_failed",
      });
      recordVoiceEnrollmentAttempt("failure");
      return voiceApiErrorToResult(error);
    }
  }

  const base = process.env.VOICE_TTS_SERVICE_URL?.trim();
  if (!base) {
    recordVoiceEnrollmentAttempt("failure");
    return { error: "Voice TTS service not configured (set VOICE_TTS_SERVICE_URL).", status: 503 };
  }

  const form = new FormData();
  for (const clip of args.clips) {
    const buf = Buffer.from(clip.audioBase64, "base64");
    const ext = clip.mimeType.includes("webm") ? "webm" : clip.mimeType.includes("wav") ? "wav" : clip.mimeType.includes("ogg") ? "ogg" : "m4a";
    form.append("speaker_wav", new Blob([buf], { type: clip.mimeType }), `clip.${ext}`);
  }

  const url = `${base.replace(/\/$/, "")}/enroll`;
  let upstream: Response;
  try {
    upstream = await fetch(url, { method: "POST", body: form });
  } catch (e) {
    await recordSystemVoiceEvent(storage, {
      component: "node_proxy",
      eventType: "upstream_failed",
      provider: "server",
      failureCode: "enroll_fetch_failed",
    });
    recordVoiceEnrollmentAttempt("failure");
    return { error: e instanceof Error ? e.message : "Enrollment fetch failed", status: 502 };
  }

  if (!upstream.ok) {
    const errText = await upstream.text();
    recordVoiceEnrollmentAttempt("failure");
    return {
      error: errText.slice(0, 500) || `Voice service returned ${upstream.status}`,
      status: upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502,
    };
  }

  const parsed = z.object({ enrollment_id: z.string().min(1) }).safeParse(await upstream.json());
  if (!parsed.success) {
    recordVoiceEnrollmentAttempt("failure");
    return { error: "Voice service returned an unexpected enrollment response.", status: 502 };
  }
  recordVoiceEnrollmentAttempt("success");
  return { enrollmentId: parsed.data.enrollment_id, clipCount: args.clips.length };
}

export async function proxyVoiceSynthesis(
  args: { childId: number; enrollmentId?: string | null } & VoiceSpeakInput,
): Promise<{ buffer: Buffer; contentType: string } | { error: string; status: number }> {
  if (isVoiceApiEnabled()) {
    const built = await buildVoiceApiSynthesisInput(args.childId, args, args.enrollmentId);
    if ("error" in built) return built;
    const startedAt = Date.now();
    try {
      const audio = await getVoiceApiClient().synthesize(built);
      await recordSystemVoiceEvent(storage, {
        component: "node_proxy",
        eventType: "request_completed",
        provider: "server",
        latencyMs: Date.now() - startedAt,
        statusCode: 200,
      });
      return { buffer: Buffer.from(audio.bytes), contentType: audio.contentType };
    } catch (error) {
      await recordSystemVoiceEvent(storage, {
        component: "node_proxy",
        eventType: "upstream_failed",
        provider: "server",
        failureCode: "fetch_failed",
      });
      return voiceApiErrorToResult(error);
    }
  }

  const base = process.env.VOICE_TTS_SERVICE_URL?.trim();
  if (!base) {
    await recordSystemVoiceEvent(storage, {
      component: "node_proxy",
      eventType: "provider_unavailable",
      provider: "server",
      failureCode: "voice_service_not_configured",
    });
    return { error: "Voice TTS service not configured (set VOICE_TTS_SERVICE_URL).", status: 503 };
  }

  const built = await buildSynthesisForm(args.childId, args, args.enrollmentId);
  if ("error" in built) return built;
  const form = built;

  const url = `${base.replace(/\/$/, "")}/synthesize`;
  let upstream: Response;
  const startedAt = Date.now();
  try {
    upstream = await fetch(url, { method: "POST", body: form });
  } catch (e) {
    await recordSystemVoiceEvent(storage, {
      component: "node_proxy",
      eventType: "upstream_failed",
      provider: "server",
      failureCode: "fetch_failed",
    });
    const msg = e instanceof Error ? e.message : "Upstream fetch failed";
    return { error: msg, status: 502 };
  }

  if (!upstream.ok) {
    await recordSystemVoiceEvent(storage, {
      component: "node_proxy",
      eventType: "upstream_failed",
      provider: "server",
      statusCode: upstream.status,
      failureCode: "upstream_status_not_ok",
    });
    const errText = await upstream.text();
    return {
      error: errText.slice(0, 500) || `Voice service returned ${upstream.status}`,
      status: upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502,
    };
  }

  const buf = Buffer.from(await upstream.arrayBuffer());
  const contentType = upstream.headers.get("content-type") ?? "audio/wav";
  await recordSystemVoiceEvent(storage, {
    component: "node_proxy",
    eventType: "request_completed",
    provider: "server",
    latencyMs: Date.now() - startedAt,
    statusCode: upstream.status,
  });
  return { buffer: buf, contentType };
}

/** Pipe-through stream from `POST /synthesize/stream` (AUX1-framed WAV chunks). */
export async function proxyVoiceSynthesisStream(
  args: { childId: number; enrollmentId?: string | null } & VoiceSpeakInput,
): Promise<{ stream: Readable; contentType: string } | { error: string; status: number }> {
  if (isVoiceApiEnabled()) {
    const built = await buildVoiceApiSynthesisInput(args.childId, args, args.enrollmentId);
    if ("error" in built) return built;
    const startedAt = Date.now();
    try {
      const audio = await getVoiceApiClient().synthesizeStream(built);
      await recordSystemVoiceEvent(storage, {
        component: "node_proxy",
        eventType: "request_completed",
        provider: "server",
        latencyMs: Date.now() - startedAt,
        statusCode: 200,
      });
      return {
        stream: Readable.fromWeb(audio.body as import("stream/web").ReadableStream<Uint8Array>),
        contentType: audio.contentType,
      };
    } catch (error) {
      await recordSystemVoiceEvent(storage, {
        component: "node_proxy",
        eventType: "stream_failed",
        provider: "server",
        failureCode: "stream_fetch_failed",
      });
      return voiceApiErrorToResult(error);
    }
  }

  const base = process.env.VOICE_TTS_SERVICE_URL?.trim();
  if (!base) {
    await recordSystemVoiceEvent(storage, {
      component: "node_proxy",
      eventType: "provider_unavailable",
      provider: "server",
      failureCode: "voice_service_not_configured",
    });
    return { error: "Voice TTS service not configured (set VOICE_TTS_SERVICE_URL).", status: 503 };
  }

  const built = await buildSynthesisForm(args.childId, args, args.enrollmentId);
  if ("error" in built) return built;
  const form = built;

  const url = `${base.replace(/\/$/, "")}/synthesize/stream`;
  let upstream: Response;
  const startedAt = Date.now();
  try {
    upstream = await fetch(url, { method: "POST", body: form });
  } catch (e) {
    await recordSystemVoiceEvent(storage, {
      component: "node_proxy",
      eventType: "stream_failed",
      provider: "server",
      failureCode: "stream_fetch_failed",
    });
    const msg = e instanceof Error ? e.message : "Upstream fetch failed";
    return { error: msg, status: 502 };
  }

  if (!upstream.ok) {
    await recordSystemVoiceEvent(storage, {
      component: "node_proxy",
      eventType: "upstream_failed",
      provider: "server",
      statusCode: upstream.status,
      failureCode: "stream_status_not_ok",
    });
    const errText = await upstream.text();
    return {
      error: errText.slice(0, 500) || `Voice service returned ${upstream.status}`,
      status: upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502,
    };
  }

  if (!upstream.body) {
    await recordSystemVoiceEvent(storage, {
      component: "node_proxy",
      eventType: "stream_failed",
      provider: "server",
      statusCode: upstream.status,
      failureCode: "empty_stream_body",
    });
    return { error: "Voice service returned empty body.", status: 502 };
  }

  const stream = Readable.fromWeb(upstream.body as import("stream/web").ReadableStream<Uint8Array>);
  const contentType = upstream.headers.get("content-type") ?? "application/octet-stream";
  await recordSystemVoiceEvent(storage, {
    component: "node_proxy",
    eventType: "request_completed",
    provider: "server",
    latencyMs: Date.now() - startedAt,
    statusCode: upstream.status,
  });
  return { stream, contentType };
}

export async function probeVoiceServiceHealth(): Promise<{
  configured: boolean;
  reachable: boolean;
  cuda?: boolean;
  mps?: boolean;
  device?: string;
  version?: string;
  message?: string;
}> {
  if (isVoiceApiEnabled()) {
    try {
      const health = await getVoiceApiClient().health();
      return {
        configured: true,
        reachable: health.ok !== false,
        cuda: health.cuda,
        mps: health.mps,
        device: health.device,
        version: health.version,
      };
    } catch (error) {
      return {
        configured: true,
        reachable: false,
        message: error instanceof Error ? error.message : "voice-api unreachable.",
      };
    }
  }

  const base = process.env.VOICE_TTS_SERVICE_URL?.trim();
  if (!base) {
    return {
      configured: false,
      reachable: false,
      message: "VOICE_TTS_SERVICE_URL is not set.",
    };
  }
  try {
    const upstream = await fetch(`${base.replace(/\/$/, "")}/health`, {
      method: "GET",
      signal: AbortSignal.timeout(4000),
    });
    if (!upstream.ok) {
      return {
        configured: true,
        reachable: false,
        message: `Voice service returned ${upstream.status}.`,
      };
    }
    const body = (await upstream.json().catch(() => ({}))) as {
      ok?: boolean;
      cuda?: boolean;
      mps?: boolean;
      device?: string;
      version?: string;
    };
    return {
      configured: true,
      reachable: body.ok !== false,
      ...(typeof body.cuda === "boolean" ? { cuda: body.cuda } : {}),
      ...(typeof body.mps === "boolean" ? { mps: body.mps } : {}),
      ...(typeof body.device === "string" ? { device: body.device } : {}),
      ...(typeof body.version === "string" ? { version: body.version } : {}),
    };
  } catch (e) {
    return {
      configured: true,
      reachable: false,
      message: e instanceof Error ? e.message : "Voice service unreachable.",
    };
  }
}

/** Force-load XTTS so the first caregiver Speak isn’t a cold start. */
export async function warmVoiceService(): Promise<{
  ok: boolean;
  modelLoaded?: boolean;
  device?: string;
  message?: string;
}> {
  if (isVoiceApiEnabled()) {
    try {
      const warmup = await getVoiceApiClient().warmup();
      return { ok: warmup.ok !== false, modelLoaded: warmup.model_loaded === true, device: warmup.device };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : "voice-api warmup failed." };
    }
  }

  const base = process.env.VOICE_TTS_SERVICE_URL?.trim();
  if (!base) {
    return { ok: false, message: "VOICE_TTS_SERVICE_URL is not set." };
  }
  try {
    const upstream = await fetch(`${base.replace(/\/$/, "")}/warmup`, {
      method: "POST",
      signal: AbortSignal.timeout(180_000),
    });
    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => "");
      return {
        ok: false,
        message: errText.slice(0, 200) || `Voice service returned ${upstream.status}.`,
      };
    }
    const body = (await upstream.json().catch(() => ({}))) as {
      ok?: boolean;
      model_loaded?: boolean;
      device?: string;
    };
    return {
      ok: body.ok !== false,
      modelLoaded: body.model_loaded === true,
      ...(typeof body.device === "string" ? { device: body.device } : {}),
    };
  } catch (e) {
    return {
      ok: false,
      message: e instanceof Error ? e.message : "Voice service warmup failed.",
    };
  }
}
