/**
 * Proxies TTS requests to an external Python voice service (e.g. Coqui XTTS).
 * Set VOICE_TTS_SERVICE_URL to the base URL (no trailing slash required).
 */
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { z } from "zod";
import { getVoiceSample } from "./voiceSamples";
import type { VoiceEnrollInput, VoiceSpeakInput } from "@shared/routes";
import { storage } from "./storage";
import type { VoiceEmbeddingItem } from "./storage/types";
import { recordSystemVoiceEvent } from "./voiceTelemetry";
import { recordVoiceEnrollmentRequest } from "./observability/metrics";
import { isVoiceEnrollmentId } from "./voiceEnrollmentId";
import { normalizeCommunicationBoard } from "@shared/communicationBoard";

const MAX_TEXT = 500;

const SERVICE_TOKEN_HEADER = "x-auxel-service-token";

/** The voice service rejects calls without the shared service token (VERIFY-2). */
function voiceServiceHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = process.env.VOICE_SERVICE_TOKEN?.trim();
  return { ...(token ? { [SERVICE_TOKEN_HEADER]: token } : {}), ...extra };
}

/**
 * Exchanges the child's stored enrollment id for a single-use handle (VERIFY-2). The id is read,
 * sent only on this internal call, and dropped when the function returns; it is never logged,
 * cached or returned. When the voice service doesn't know the id (404), the id is discarded and the
 * board shows that re-enrollment is needed. Returns null when there is no usable enrollment.
 */
async function enrollmentHandleForChild(childId: number, base: string): Promise<string | null> {
  const enrollmentId = await storage.getVoiceEnrollmentId(childId);
  if (!enrollmentId) return null;
  let upstream: Response;
  try {
    upstream = await fetch(`${base.replace(/\/$/, "")}/enrollments/handle`, {
      method: "POST",
      // Service token: never forwarded by a redirect.
      redirect: "error",
      headers: voiceServiceHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ enrollment_id: enrollmentId }),
    });
  } catch {
    await recordSystemVoiceEvent(storage, {
      component: "node_proxy",
      eventType: "upstream_failed",
      provider: "server",
      failureCode: "enrollment_handle_fetch_failed",
    });
    return null;
  }
  if (upstream.status === 404) {
    await discardEnrollment(childId);
    return null;
  }
  const body: unknown = await upstream.json().catch(() => undefined);
  const parsed = z.object({ handle: z.string().min(16).max(256) }).safeParse(body);
  if (!upstream.ok || !parsed.success) {
    await recordSystemVoiceEvent(storage, {
      component: "node_proxy",
      eventType: "upstream_failed",
      provider: "server",
      statusCode: upstream.status,
      failureCode: "enrollment_handle_unavailable",
    });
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
  await recordSystemVoiceEvent(storage, {
    component: "node_proxy",
    eventType: "service_error",
    provider: "server",
    failureCode: "enrollment_discarded",
  });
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
  base: string,
): Promise<FormData | { error: string; status: number }> {
  const text = input.text.trim();
  if (!text || text.length > MAX_TEXT) {
    return { error: "Invalid text.", status: 400 };
  }

  const form = new FormData();
  form.append("text", text);
  appendProsodyFields(form, input);

  // Single-use handle per request: the enrollment id itself never travels with a speak request.
  const handle = await enrollmentHandleForChild(childId, base);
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

export async function proxyVoiceEnroll(
  args: { childId: number } & VoiceEnrollInput,
): Promise<{ enrollmentId: string; clipCount: number } | { error: string; status: number }> {
  const base = process.env.VOICE_TTS_SERVICE_URL?.trim();
  if (!base) {
    recordVoiceEnrollmentRequest("not_configured");
    return { error: "Voice TTS service not configured (set VOICE_TTS_SERVICE_URL).", status: 503 };
  }

  const form = new FormData();
  for (const clip of args.clips) {
    const buf = Buffer.from(clip.audioBase64, "base64");
    const ext = clip.mimeType.includes("webm") ? "webm" : clip.mimeType.includes("wav") ? "wav" : clip.mimeType.includes("ogg") ? "ogg" : "m4a";
    form.append("speaker_wav", new Blob([buf], { type: clip.mimeType }), `clip.${ext}`);
    form.append("reference_text", clip.transcript);
  }

  const url = `${base.replace(/\/$/, "")}/enroll`;
  let upstream: Response;
  try {
    upstream = await fetch(url, { method: "POST", body: form, redirect: "error", headers: voiceServiceHeaders() });
  } catch (e) {
    await recordSystemVoiceEvent(storage, {
      component: "node_proxy",
      eventType: "upstream_failed",
      provider: "server",
      failureCode: "enroll_fetch_failed",
    });
    recordVoiceEnrollmentRequest("unreachable");
    return { error: e instanceof Error ? e.message : "Enrollment fetch failed", status: 502 };
  }

  if (!upstream.ok) {
    recordVoiceEnrollmentRequest(upstream.status >= 500 ? "upstream_server_error" : "upstream_client_error");
    const errText = await upstream.text();
    return {
      error: errText.slice(0, 500) || `Voice service returned ${upstream.status}`,
      status: upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502,
    };
  }

  // A body that is not JSON (or is truncated) is a bad response too, not an unhandled 500.
  const body: unknown = await upstream.json().catch(() => undefined);
  // The service issues sha256 hex digests; anything else is never stored (VERIFY-2).
  const parsed = z.object({ enrollment_id: z.string().refine(isVoiceEnrollmentId) }).safeParse(body);
  if (!parsed.success) {
    recordVoiceEnrollmentRequest("bad_response");
    return { error: "Voice service returned an unexpected enrollment response.", status: 502 };
  }
  // success is recorded by the route once the sample is stored and the profile updated.
  return { enrollmentId: parsed.data.enrollment_id, clipCount: args.clips.length };
}

export async function proxyVoiceSynthesis(
  args: { childId: number } & VoiceSpeakInput,
): Promise<{ buffer: Buffer; contentType: string } | { error: string; status: number }> {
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

  const built = await buildSynthesisForm(args.childId, args, base);
  if ("error" in built) return built;
  const form = built;

  const url = `${base.replace(/\/$/, "")}/synthesize`;
  let upstream: Response;
  const startedAt = Date.now();
  try {
    upstream = await fetch(url, { method: "POST", body: form, redirect: "error", headers: voiceServiceHeaders() });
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
  args: { childId: number } & VoiceSpeakInput,
): Promise<{ stream: Readable; contentType: string } | { error: string; status: number }> {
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

  const built = await buildSynthesisForm(args.childId, args, base);
  if ("error" in built) return built;
  const form = built;

  const url = `${base.replace(/\/$/, "")}/synthesize/stream`;
  let upstream: Response;
  const startedAt = Date.now();
  try {
    upstream = await fetch(url, { method: "POST", body: form, redirect: "error", headers: voiceServiceHeaders() });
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

/**
 * S3-4: asks voice-service to delete these embeddings. Throws unless it confirms (missing counts as done).
 * The request is aborted at its deadline, and a timeout says so, so the pending record shows why.
 */
export async function deleteVoiceEmbeddings(
  items: readonly VoiceEmbeddingItem[],
  opts: { timeoutMs?: number } = {},
): Promise<void> {
  const base = process.env.VOICE_TTS_SERVICE_URL?.trim();
  if (!base) throw new Error("voice service not configured (VOICE_TTS_SERVICE_URL)");
  const timeoutMs = opts.timeoutMs ?? EMBEDDING_DELETE_TIMEOUT_MS;
  let res: Response;
  try {
    res = await fetch(`${base.replace(/\/$/, "")}/embeddings/delete`, {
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
  } catch (err) {
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
      throw new Error(`voice-service /embeddings/delete timed out after ${timeoutMs} ms`, { cause: err });
    }
    throw err;
  }
  // The body is not needed; release it without reading an unbounded answer.
  await res.body?.cancel().catch(() => undefined);
  if (!res.ok) throw new Error(`voice-service answered ${res.status} to /embeddings/delete`);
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
