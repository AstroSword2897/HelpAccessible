/**
 * Proxies TTS requests to an external Python voice service (e.g. Coqui XTTS).
 * Set VOICE_TTS_SERVICE_URL to the base URL (no trailing slash required).
 */
import { Readable } from "node:stream";
import { getVoiceSample } from "./voiceSamples";
import type { VoiceSpeakInput } from "@shared/routes";

const MAX_TEXT = 500;

function appendProsodyFields(form: FormData, input: VoiceSpeakInput): void {
  if (input.speed != null) form.append("speed", String(input.speed));
  if (input.temperature != null) form.append("temperature", String(input.temperature));
  if (input.lengthPenalty != null) form.append("length_penalty", String(input.lengthPenalty));
  if (input.repetitionPenalty != null) form.append("repetition_penalty", String(input.repetitionPenalty));
  if (input.topK != null) form.append("top_k", String(input.topK));
  if (input.topP != null) form.append("top_p", String(input.topP));
  if (input.emotion != null) form.append("emotion", input.emotion);
}

function buildSynthesisForm(
  childId: number,
  input: VoiceSpeakInput,
): FormData | { error: string; status: number } {
  const text = input.text.trim();
  if (!text || text.length > MAX_TEXT) {
    return { error: "Invalid text.", status: 400 };
  }

  const sample = getVoiceSample(childId);
  if (!sample) {
    return {
      error: "No voice sample enrolled. Upload a reference recording in Configuration.",
      status: 400,
    };
  }

  const form = new FormData();
  form.append("text", text);
  const ext =
    sample.mime.includes("webm") ? "webm" : sample.mime.includes("wav") ? "wav" : sample.mime.includes("ogg") ? "ogg" : "bin";
  form.append("speaker_wav", new Blob([sample.buffer], { type: sample.mime }), `speaker.${ext}`);
  appendProsodyFields(form, input);
  return form;
}

export async function proxyVoiceSynthesis(
  args: { childId: number } & VoiceSpeakInput,
): Promise<{ buffer: Buffer; contentType: string } | { error: string; status: number }> {
  const base = process.env.VOICE_TTS_SERVICE_URL?.trim();
  if (!base) {
    return { error: "Voice TTS service not configured (set VOICE_TTS_SERVICE_URL).", status: 503 };
  }

  const built = buildSynthesisForm(args.childId, args);
  if ("error" in built) return built;
  const form = built;

  const url = `${base.replace(/\/$/, "")}/synthesize`;
  let upstream: Response;
  try {
    upstream = await fetch(url, { method: "POST", body: form });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Upstream fetch failed";
    return { error: msg, status: 502 };
  }

  if (!upstream.ok) {
    const errText = await upstream.text();
    return {
      error: errText.slice(0, 500) || `Voice service returned ${upstream.status}`,
      status: upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502,
    };
  }

  const buf = Buffer.from(await upstream.arrayBuffer());
  const contentType = upstream.headers.get("content-type") ?? "audio/wav";
  return { buffer: buf, contentType };
}

/** Pipe-through stream from `POST /synthesize/stream` (AUX1-framed WAV chunks). */
export async function proxyVoiceSynthesisStream(
  args: { childId: number } & VoiceSpeakInput,
): Promise<{ stream: Readable; contentType: string } | { error: string; status: number }> {
  const base = process.env.VOICE_TTS_SERVICE_URL?.trim();
  if (!base) {
    return { error: "Voice TTS service not configured (set VOICE_TTS_SERVICE_URL).", status: 503 };
  }

  const built = buildSynthesisForm(args.childId, args);
  if ("error" in built) return built;
  const form = built;

  const url = `${base.replace(/\/$/, "")}/synthesize/stream`;
  let upstream: Response;
  try {
    upstream = await fetch(url, { method: "POST", body: form });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Upstream fetch failed";
    return { error: msg, status: 502 };
  }

  if (!upstream.ok) {
    const errText = await upstream.text();
    return {
      error: errText.slice(0, 500) || `Voice service returned ${upstream.status}`,
      status: upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502,
    };
  }

  if (!upstream.body) {
    return { error: "Voice service returned empty body.", status: 502 };
  }

  const stream = Readable.fromWeb(upstream.body as import("stream/web").ReadableStream<Uint8Array>);
  const contentType = upstream.headers.get("content-type") ?? "application/octet-stream";
  return { stream, contentType };
}
