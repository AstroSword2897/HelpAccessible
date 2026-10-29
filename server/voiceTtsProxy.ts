/**
 * Proxies TTS requests to an external Python voice service (e.g. Coqui XTTS).
 * Set VOICE_TTS_SERVICE_URL to the base URL (no trailing slash required).
 * VOICE-1: every call has a deadline and every answer is read up to a cap (server/voiceUpstream.ts).
 */
import { createHash } from "node:crypto";
import type { Readable } from "node:stream";
import { z } from "zod";
import { getVoiceSample } from "./voiceSamples";
import { VOICE_TELEMETRY_MAX_LATENCY_MS, type VoiceEnrollInput, type VoiceSpeakInput } from "@shared/routes";
import type { VoiceSystemEventType } from "@shared/schema";
import { storage } from "./storage";
import { logger } from "./log";
import type { VoiceEmbeddingItem } from "./storage/types";
import { recordSystemVoiceEvent } from "./voiceTelemetry";
import { recordVoiceEnrollmentRequest } from "./observability/metrics";
import { recordVoiceStream } from "./observability/voiceStreamMetrics";
import { isVoiceEnrollmentId } from "./voiceEnrollmentId";
import { normalizeCommunicationBoard } from "@shared/communicationBoard";
import {
  attempt,
  deadlineReason,
  guardStream,
  isAudioContentType,
  readCapped,
  readErrorText,
  readJsonCapped,
  releaseBody,
  voiceLimits,
  type StreamEnd,
  type VoiceLimits,
} from "./voiceUpstream";

const MAX_TEXT = 500;

const SERVICE_TOKEN_HEADER = "x-auxel-service-token";

type VoiceServiceOverride = { url: string; token: string };
let voiceServiceOverride: VoiceServiceOverride | undefined;

/** Development startup supplies generated credentials here without rewriting process.env. */
export function configureLocalVoiceService(config: VoiceServiceOverride | undefined): void {
  voiceServiceOverride = config;
}

/** A deadline answers 504, so the client can tell "too slow" from "refused". */
const DEADLINE_STATUS = 504;
const NOT_CONFIGURED_MESSAGE = "Voice TTS service not configured (set VOICE_TTS_SERVICE_URL).";
const TOO_SLOW_MESSAGE = "The voice service did not answer in time.";

const handleAnswerSchema = z.object({ handle: z.string().min(16).max(256) });
/** The service issues sha256 hex digests; anything else is never stored (VERIFY-2). */
const enrollAnswerSchema = z.object({ enrollment_id: z.string().refine(isVoiceEnrollmentId) });

/** VOICE-1: tests pass small limits; production uses VOICE_LIMITS (server/voiceUpstream.ts). */
export type VoiceCallOptions = { limits?: Partial<VoiceLimits> };

type ProxyFailure = { error: string; status: number };

type ProxyEvent = { eventType: VoiceSystemEventType; failureCode?: string; statusCode?: number; latencyMs?: number };

/** The voice service rejects calls without the shared service token (VERIFY-2). */
function voiceServiceHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = voiceServiceOverride?.token ?? process.env.VOICE_SERVICE_TOKEN?.trim();
  return { ...(token ? { [SERVICE_TOKEN_HEADER]: token } : {}), ...extra };
}

/** The voice-service URL for `path`, or null when VOICE_TTS_SERVICE_URL is unset. */
function voiceServiceUrl(path: string): string | null {
  const base = voiceServiceOverride?.url ?? process.env.VOICE_TTS_SERVICE_URL?.trim();
  return base ? `${base.replace(/\/$/, "")}${path}` : null;
}

/** Every proxy telemetry event has the same component and provider. */
async function recordProxyEvent(event: ProxyEvent): Promise<void> {
  await recordSystemVoiceEvent(storage, { component: "node_proxy", provider: "server", ...event });
}

async function voiceServiceNotConfigured(): Promise<ProxyFailure> {
  await recordProxyEvent({ eventType: "provider_unavailable", failureCode: "voice_service_not_configured" });
  return { error: NOT_CONFIGURED_MESSAGE, status: 503 };
}

/** The caller's answer when an exchange threw: 504 for a deadline, 502 otherwise. */
function failedExchange(failure: { timedOut: boolean; message: string }): ProxyFailure {
  if (failure.timedOut) return { error: TOO_SLOW_MESSAGE, status: DEADLINE_STATUS };
  return { error: failure.message || "Voice service unreachable.", status: 502 };
}

/** The caller's answer when the voice service answered with an error status. */
function upstreamRefusal(status: number, errorText: string): ProxyFailure {
  return {
    error: errorText || `Voice service returned ${status}`,
    status: status >= 400 && status < 600 ? status : 502,
  };
}

type HandleAnswer = { ok: boolean; status: number; body: unknown };

async function requestHandle(url: string, enrollmentId: string, limits: VoiceLimits): Promise<HandleAnswer> {
  const res = await fetch(url, {
    method: "POST",
    // Service token: never forwarded by a redirect.
    redirect: "error",
    headers: voiceServiceHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ enrollment_id: enrollmentId }),
    signal: AbortSignal.timeout(limits.handleMs),
  });
  if (res.status === 404) {
    await releaseBody(res.body);
    return { ok: false, status: 404, body: undefined };
  }
  return { ok: res.ok, status: res.status, body: await readJsonCapped(res, limits.smallBodyMaxBytes) };
}

/**
 * Exchanges the child's stored enrollment id for a single-use handle (VERIFY-2). The id is read,
 * sent only on this internal call, and dropped when the function returns; it is never logged,
 * cached or returned. When the voice service doesn't know the id (404), the id is discarded and the
 * board shows that re-enrollment is needed. Returns null when there is no usable enrollment.
 */
async function enrollmentHandleForChild(childId: number, limits: VoiceLimits): Promise<string | null> {
  const url = voiceServiceUrl("/enrollments/handle");
  const enrollmentId = await storage.getVoiceEnrollmentId(childId);
  if (!url || !enrollmentId) return null;
  const result = await attempt(() => requestHandle(url, enrollmentId, limits));
  if (!result.ok) {
    await recordProxyEvent({
      eventType: "upstream_failed",
      failureCode: result.timedOut ? "enrollment_handle_timeout" : "enrollment_handle_fetch_failed",
    });
    return null;
  }
  const answer = result.value;
  if (answer.status === 404) {
    await discardEnrollment(childId);
    return null;
  }
  const parsed = handleAnswerSchema.safeParse(answer.body);
  if (!answer.ok || !parsed.success) {
    await recordProxyEvent({ eventType: "upstream_failed", statusCode: answer.status, failureCode: "enrollment_handle_unavailable" });
    return null;
  }
  return parsed.data.handle;
}

/** Owner decision: an id the voice service doesn't recognise is discarded, and the caregiver re-enrolls. */
async function discardEnrollment(childId: number): Promise<void> {
  await storage.clearVoiceEnrollmentId(childId);
  const profile = await storage.getChildProfile(childId);
  if (profile) {
    const board = normalizeCommunicationBoard(profile.communicationBoard);
    await storage.updateChildProfile(childId, {
      communicationBoard: normalizeCommunicationBoard({
        ...board,
        voice: { ...board.voice, enrollmentStatus: "none" },
      }),
    });
  }
  await recordProxyEvent({ eventType: "service_error", failureCode: "enrollment_discarded" });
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
  limits: VoiceLimits,
): Promise<FormData | ProxyFailure> {
  const text = input.text.trim();
  if (!text || text.length > MAX_TEXT) {
    return { error: "Invalid text.", status: 400 };
  }

  const form = new FormData();
  form.append("text", text);
  appendProsodyFields(form, input);

  // Single-use handle per request: the enrollment id itself never travels with a speak request.
  const handle = await enrollmentHandleForChild(childId, limits);
  if (handle) {
    form.append("enrollment_handle", handle);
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

function enrollmentForm(clips: VoiceEnrollInput["clips"]): FormData {
  const form = new FormData();
  for (const clip of clips) {
    const buf = Buffer.from(clip.audioBase64, "base64");
    const ext = clip.mimeType.includes("webm") ? "webm" : clip.mimeType.includes("wav") ? "wav" : clip.mimeType.includes("ogg") ? "ogg" : "m4a";
    form.append("speaker_wav", new Blob([buf], { type: clip.mimeType }), `clip.${ext}`);
    form.append("reference_text", clip.transcript);
  }
  return form;
}

type EnrollAnswer = { ok: true; body: unknown } | { ok: false; status: number; errorText: string };

async function requestEnrollment(url: string, form: FormData, limits: VoiceLimits): Promise<EnrollAnswer> {
  const res = await fetch(url, {
    method: "POST",
    body: form,
    // Service token: never forwarded by a redirect.
    redirect: "error",
    headers: voiceServiceHeaders(),
    signal: AbortSignal.timeout(limits.enrollMs),
  });
  if (!res.ok) return { ok: false, status: res.status, errorText: await readErrorText(res, limits.smallBodyMaxBytes) };
  // A body that is not JSON (or is truncated or oversized) is a bad answer too, not an unhandled 500.
  return { ok: true, body: await readJsonCapped(res, limits.smallBodyMaxBytes) };
}

export async function proxyVoiceEnroll(
  args: { childId: number } & VoiceEnrollInput,
  opts: VoiceCallOptions = {},
): Promise<{ enrollmentId: string; clipCount: number } | ProxyFailure> {
  const url = voiceServiceUrl("/enroll");
  if (!url) {
    recordVoiceEnrollmentRequest("not_configured");
    return { error: NOT_CONFIGURED_MESSAGE, status: 503 };
  }
  const result = await attempt(() => requestEnrollment(url, enrollmentForm(args.clips), voiceLimits(opts.limits)));
  if (!result.ok) {
    await recordProxyEvent({ eventType: "upstream_failed", failureCode: result.timedOut ? "enroll_timeout" : "enroll_fetch_failed" });
    recordVoiceEnrollmentRequest("unreachable");
    return failedExchange(result);
  }
  const answer = result.value;
  if (!answer.ok) {
    recordVoiceEnrollmentRequest(answer.status >= 500 ? "upstream_server_error" : "upstream_client_error");
    return upstreamRefusal(answer.status, answer.errorText);
  }
  const parsed = enrollAnswerSchema.safeParse(answer.body);
  if (!parsed.success) {
    recordVoiceEnrollmentRequest("bad_response");
    return { error: "Voice service returned an unexpected enrollment response.", status: 502 };
  }
  // success is recorded by the route once the sample is stored and the profile updated.
  return { enrollmentId: parsed.data.enrollment_id, clipCount: args.clips.length };
}

type SynthesisAnswer =
  | { kind: "audio"; status: number; buffer: Buffer; contentType: string }
  | { kind: "refused"; status: number; errorText: string }
  | { kind: "rejected"; status: number; failureCode: "bad_content_type" | "response_too_large"; error: string };

/** One `/synthesize` exchange. The deadline covers the answer's body as well as its headers. */
async function requestSynthesis(url: string, form: FormData, limits: VoiceLimits): Promise<SynthesisAnswer> {
  const res = await fetch(url, {
    method: "POST",
    body: form,
    // Service token: never forwarded by a redirect.
    redirect: "error",
    headers: voiceServiceHeaders(),
    signal: AbortSignal.timeout(limits.synthesizeMs),
  });
  if (!res.ok) return { kind: "refused", status: res.status, errorText: await readErrorText(res, limits.smallBodyMaxBytes) };
  const contentType = res.headers.get("content-type");
  if (!isAudioContentType(contentType)) {
    await releaseBody(res.body);
    return { kind: "rejected", status: res.status, failureCode: "bad_content_type", error: "Voice service returned something other than audio." };
  }
  const buffer = await readCapped(res.body, limits.synthesisMaxBytes);
  if (!buffer) {
    return { kind: "rejected", status: res.status, failureCode: "response_too_large", error: "Voice service returned more audio than allowed." };
  }
  return { kind: "audio", status: res.status, buffer, contentType };
}

export async function proxyVoiceSynthesis(
  args: { childId: number } & VoiceSpeakInput,
  opts: VoiceCallOptions = {},
): Promise<{ buffer: Buffer; contentType: string } | ProxyFailure> {
  const limits = voiceLimits(opts.limits);
  const url = voiceServiceUrl("/synthesize");
  if (!url) return voiceServiceNotConfigured();
  const form = await buildSynthesisForm(args.childId, args, limits);
  if ("error" in form) return form;

  const startedAt = Date.now();
  const result = await attempt(() => requestSynthesis(url, form, limits));
  if (!result.ok) {
    await recordProxyEvent({ eventType: "upstream_failed", failureCode: result.timedOut ? "synthesize_timeout" : "fetch_failed" });
    return failedExchange(result);
  }
  const answer = result.value;
  if (answer.kind === "refused") {
    await recordProxyEvent({ eventType: "upstream_failed", statusCode: answer.status, failureCode: "upstream_status_not_ok" });
    return upstreamRefusal(answer.status, answer.errorText);
  }
  if (answer.kind === "rejected") {
    await recordProxyEvent({ eventType: "upstream_failed", statusCode: answer.status, failureCode: answer.failureCode });
    return { error: answer.error, status: 502 };
  }
  await recordProxyEvent({ eventType: "request_completed", latencyMs: Date.now() - startedAt, statusCode: answer.status });
  return { buffer: answer.buffer, contentType: answer.contentType };
}

/** Starts `/synthesize/stream`. Only the headers are on this deadline; guardStream times the body. */
async function requestStream(url: string, form: FormData, limits: VoiceLimits): Promise<Response> {
  const headersDeadline = new AbortController();
  const timer = setTimeout(() => headersDeadline.abort(deadlineReason("voice stream headers")), limits.streamHeadersMs);
  try {
    return await fetch(url, { method: "POST", body: form, redirect: "error", headers: voiceServiceHeaders(), signal: headersDeadline.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Pipe-through stream from `POST /synthesize/stream` (AUX1-framed WAV chunks). */
export async function proxyVoiceSynthesisStream(
  args: { childId: number } & VoiceSpeakInput,
  opts: VoiceCallOptions = {},
): Promise<{ stream: Readable; contentType: string } | ProxyFailure> {
  const limits = voiceLimits(opts.limits);
  const url = voiceServiceUrl("/synthesize/stream");
  if (!url) return voiceServiceNotConfigured();
  const form = await buildSynthesisForm(args.childId, args, limits);
  if ("error" in form) return form;

  const startedAt = Date.now();
  const result = await attempt(() => requestStream(url, form, limits));
  if (!result.ok) {
    await recordProxyEvent({ eventType: "stream_failed", failureCode: result.timedOut ? "stream_headers_timeout" : "stream_fetch_failed" });
    return failedExchange(result);
  }
  const upstream = result.value;
  if (!upstream.ok) {
    await recordProxyEvent({ eventType: "upstream_failed", statusCode: upstream.status, failureCode: "stream_status_not_ok" });
    return upstreamRefusal(upstream.status, await readErrorText(upstream, limits.smallBodyMaxBytes));
  }
  if (!upstream.body) {
    await recordProxyEvent({ eventType: "stream_failed", statusCode: upstream.status, failureCode: "empty_stream_body" });
    return { error: "Voice service returned empty body.", status: 502 };
  }
  const report = streamEndReporter({ startedAt, firstByteMs: Date.now() - startedAt, statusCode: upstream.status });
  return {
    stream: guardStream(upstream.body, limits, report),
    contentType: upstream.headers.get("content-type") ?? "application/octet-stream",
  };
}

/** Records how a stream ended: metrics always, and a system event unless the client closed it. */
function streamEndReporter(ctx: { startedAt: number; firstByteMs: number; statusCode: number }): (end: StreamEnd) => void {
  return (end) => {
    recordVoiceStream({ outcome: end.outcome, firstByteMs: ctx.firstByteMs, durationMs: end.durationMs, bytes: end.bytes });
    const event = streamEndEvent(end, Date.now() - ctx.startedAt, ctx.statusCode);
    if (!event) return;
    recordProxyEvent(event).catch((err: unknown) => {
      logger.warn({ err, component: "voice_proxy" }, "voice stream telemetry write failed");
    });
  };
}

/**
 * VOICE-1 §5: a stream counts as completed only when its last byte is delivered (latency = the whole
 * delivery). A client that disconnects is not a service failure, so it has no system event.
 */
function streamEndEvent(end: StreamEnd, totalMs: number, statusCode: number): ProxyEvent | null {
  switch (end.outcome) {
    case "client_closed":
      return null;
    case "completed":
      return { eventType: "request_completed", latencyMs: Math.min(totalMs, VOICE_TELEMETRY_MAX_LATENCY_MS), statusCode };
    case "failed":
      return { eventType: "stream_failed", statusCode, failureCode: `stream_${end.reason}` };
  }
}

/**
 * S3-4: the embeddings voice-service holds for a child: its enrollment's latents (by enrollment id) and
 * the reference latents of its stored sample (voice-service keys them by the SHA-256 of the bytes this
 * proxy sends, which are the stored sample). None when no voice service is configured: nothing was sent.
 * Throws if the sample cannot be read, so account deletion stops before changing anything.
 */
export async function voiceEmbeddingItemsForChild(childId: number): Promise<VoiceEmbeddingItem[]> {
  if (!process.env.VOICE_TTS_SERVICE_URL?.trim()) return [];
  const items: VoiceEmbeddingItem[] = [];
  const enrollmentId = await storage.getVoiceEnrollmentId(childId);
  if (enrollmentId && isVoiceEnrollmentId(enrollmentId)) items.push({ kind: "enrollment", itemId: enrollmentId });
  const sample = await getVoiceSample(childId);
  if (sample) items.push({ kind: "reference", itemId: createHash("sha256").update(sample.buffer).digest("hex") });
  return items;
}

/** A stalled delete must not hold account deletion or the sweeper. */
const EMBEDDING_DELETE_TIMEOUT_MS = 10_000;

type EmbeddingDeleteAnswer = { ok: true } | { ok: false; status: number; errorText: string };

async function requestEmbeddingDelete(
  url: string,
  items: readonly VoiceEmbeddingItem[],
  timeoutMs: number,
  limits: VoiceLimits,
): Promise<EmbeddingDeleteAnswer> {
  const res = await fetch(url, {
    method: "POST",
    // Service token: never forwarded by a redirect.
    redirect: "error",
    headers: voiceServiceHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      enrollment_ids: items.filter((i) => i.kind === "enrollment").map((i) => i.itemId),
      reference_hashes: items.filter((i) => i.kind === "reference").map((i) => i.itemId),
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) return { ok: false, status: res.status, errorText: await readErrorText(res, limits.smallBodyMaxBytes) };
  // 0.4: the body of a confirmation is not needed; release it without reading it.
  await releaseBody(res.body);
  return { ok: true };
}

/**
 * S3-4: asks voice-service to delete these embeddings. Throws unless it confirms (missing counts as done).
 * The request is aborted at its deadline, and a timeout says so, so the pending record shows why.
 * 0.4: uses the VOICE-1 reader (attempt, capped error text, released bodies) like every other voice call.
 */
export async function deleteVoiceEmbeddings(
  items: readonly VoiceEmbeddingItem[],
  opts: { timeoutMs?: number; limits?: Partial<VoiceLimits> } = {},
): Promise<void> {
  const url = voiceServiceUrl("/embeddings/delete");
  if (!url) throw new Error("voice service not configured (VOICE_TTS_SERVICE_URL)");
  const timeoutMs = opts.timeoutMs ?? EMBEDDING_DELETE_TIMEOUT_MS;
  const result = await attempt(() => requestEmbeddingDelete(url, items, timeoutMs, voiceLimits(opts.limits)));
  if (!result.ok) {
    if (result.timedOut) throw new Error(`voice-service /embeddings/delete timed out after ${timeoutMs} ms`);
    throw new Error(`voice-service /embeddings/delete failed: ${result.message}`);
  }
  const answer = result.value;
  if (!answer.ok) {
    const detail = answer.errorText ? `: ${answer.errorText}` : "";
    throw new Error(`voice-service answered ${answer.status} to /embeddings/delete${detail}`);
  }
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
  const base = process.env.VOICE_TTS_SERVICE_URL?.trim();
  if (!base) {
    return { ok: false, message: "VOICE_TTS_SERVICE_URL is not set." };
  }
  try {
    const upstream = await fetch(`${base.replace(/\/$/, "")}/warmup`, {
      method: "POST",
      // Service token: never forwarded by a redirect.
      redirect: "error",
      headers: voiceServiceHeaders(),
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
