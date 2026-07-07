/**
 * Tablet-side speech output.
 * - `browser`: Web Speech API
 * - `server`: POST /api/voice/speak/stream (falls back to /api/voice/speak) → Coqui XTTS proxy
 */
import { api } from "@shared/routes";
import type { VoiceCloneTtsMode } from "@shared/schema";
import type { VoiceAnalyticsEventInput, VoiceSpeakInput } from "@shared/routes";

const VOICE_UI_ACTION_ID = "aacSpeakButton";
type VoiceTelemetryContext = {
  childId?: number;
  uiActionId?: string;
};

function buildVoiceEvent(
  event: Omit<VoiceAnalyticsEventInput, "childId" | "uiActionId">,
  telemetry?: VoiceTelemetryContext,
): VoiceAnalyticsEventInput {
  return {
    ...event,
    ...(telemetry?.childId != null ? { childId: telemetry.childId } : {}),
    uiActionId: telemetry?.uiActionId ?? VOICE_UI_ACTION_ID,
  };
}

async function trackVoiceEvent(event: VoiceAnalyticsEventInput): Promise<void> {
  try {
    await fetch(api.voiceAnalytics.event.path, {
      method: api.voiceAnalytics.event.method,
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(event),
    });
  } catch {
    // Telemetry must never interrupt the child workflow.
  }
}

function errorToFailureCode(err: unknown, fallback = "unknown_error"): string {
  if (!(err instanceof Error)) return fallback;
  const msg = err.message.toLowerCase();
  if (msg.includes("unauthorized")) return "unauthorized";
  if (msg.includes("forbidden")) return "forbidden";
  if (msg.includes("audio playback")) return "audio_playback_failed";
  if (msg.includes("stream")) return "stream_failed";
  if (msg.includes("speak failed")) return "speak_failed";
  return fallback;
}

export function speakBrowserText(text: string): Promise<void> {
  if (typeof window === "undefined" || !window.speechSynthesis) {
    return Promise.reject(new Error("Browser speech unsupported"));
  }
  window.speechSynthesis.cancel();
  return new Promise<void>((resolve, reject) => {
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 0.92;
    u.pitch = 1;
    u.onend = () => resolve();
    u.onerror = () => reject(new Error("Browser speech failed"));
    window.speechSynthesis.speak(u);
  });
}

export function stopBrowserSpeech(): void {
  if (typeof window !== "undefined" && window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
}

type StreamLeftover = { leftover: Uint8Array | null };

async function readExact(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  state: StreamLeftover,
  n: number,
): Promise<Uint8Array> {
  const out = new Uint8Array(n);
  let filled = 0;
  while (filled < n) {
    if (state.leftover && state.leftover.length > 0) {
      const take = Math.min(state.leftover.length, n - filled);
      out.set(state.leftover.subarray(0, take), filled);
      state.leftover =
        state.leftover.length > take ? state.leftover.subarray(take) : null;
      filled += take;
      continue;
    }
    const { done, value } = await reader.read();
    if (done) {
      throw new Error("Unexpected end of stream");
    }
    const need = n - filled;
    if (value.length <= need) {
      out.set(value, filled);
      filled += value.length;
    } else {
      out.set(value.subarray(0, need), filled);
      state.leftover = value.subarray(need);
      filled = n;
    }
  }
  return out;
}

/** Decode AUX1-framed stream: magic + repeated [u32_be len][wav bytes]. */
async function playAuxelTtsStream(body: ReadableStream<Uint8Array> | null): Promise<void> {
  if (!body) throw new Error("No response body");
  const reader = body.getReader();
  const state: StreamLeftover = { leftover: null };

  let magic: Uint8Array;
  try {
    magic = await readExact(reader, state, 4);
  } catch {
    throw new Error("Invalid stream (too short)");
  }
  const magicStr = String.fromCharCode(magic[0]!, magic[1]!, magic[2]!, magic[3]!);
  if (magicStr !== "AUX1") {
    throw new Error("Invalid stream format");
  }

  const audioCtx = new AudioContext();
  await audioCtx.resume().catch(() => {});
  let playhead = audioCtx.currentTime;

  while (true) {
    let lenBuf: Uint8Array;
    try {
      lenBuf = await readExact(reader, state, 4);
    } catch {
      break;
    }
    const len = new DataView(lenBuf.buffer, lenBuf.byteOffset, 4).getUint32(0, false);
    if (len === 0) break;
    if (len > 50 * 1024 * 1024) {
      throw new Error("Audio chunk too large");
    }
    let wav: Uint8Array;
    try {
      wav = await readExact(reader, state, len);
    } catch {
      break;
    }
    const ab = new ArrayBuffer(wav.byteLength);
    new Uint8Array(ab).set(wav);
    const buf = await audioCtx.decodeAudioData(ab);
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    src.connect(audioCtx.destination);
    const start = Math.max(playhead, audioCtx.currentTime);
    src.start(start);
    playhead = start + buf.duration;
  }
}

async function playBufferedWav(res: Response): Promise<void> {
  const ct = res.headers.get("content-type") ?? "";
  if (!res.ok) {
    if (ct.includes("application/json")) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(body.message ?? `Speak failed (${res.status})`);
    }
    throw new Error(`Speak failed (${res.status})`);
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  await new Promise<void>((resolve, reject) => {
    audio.onended = () => {
      URL.revokeObjectURL(url);
      resolve();
    };
    audio.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Audio playback failed"));
    };
    void audio.play().catch(reject);
  });
}

export async function speakServerTts(
  text: string,
  options?: Partial<Omit<VoiceSpeakInput, "text">>,
  telemetry?: VoiceTelemetryContext,
): Promise<void> {
  const payload = {
    text,
    childId: telemetry?.childId,
    ...options,
  } satisfies VoiceSpeakInput;
  const startedAt = Date.now();
  await trackVoiceEvent(buildVoiceEvent({
    eventType: "tts_requested",
    provider: "server",
  }, telemetry));
  try {
    const streamRes = await fetch(api.voiceSpeakStream.path, {
      method: api.voiceSpeakStream.method,
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!streamRes.ok && (streamRes.status === 401 || streamRes.status === 403)) {
      const ct = streamRes.headers.get("content-type") ?? "";
      if (ct.includes("application/json")) {
        const body = (await streamRes.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message ?? `Speak failed (${streamRes.status})`);
      }
      throw new Error(`Speak failed (${streamRes.status})`);
    }

    const streamMarker = streamRes.headers.get("x-auxel-tts-stream");
    if (streamRes.ok && streamMarker) {
      try {
        await playAuxelTtsStream(streamRes.body);
        await trackVoiceEvent(buildVoiceEvent({
          eventType: "tts_succeeded",
          provider: "server",
          latencyMs: Date.now() - startedAt,
        }, telemetry));
        return;
      } catch (err) {
        await trackVoiceEvent(buildVoiceEvent({
          eventType: "fallback_used",
          provider: "server",
          failureCode: errorToFailureCode(err, "stream_decode_failed"),
        }, telemetry));
        streamRes.body?.cancel().catch(() => {});
        // Fall through to buffered synthesis
      }
    }

    const bufRes = await fetch(api.voiceSpeak.path, {
      method: api.voiceSpeak.method,
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    await playBufferedWav(bufRes);
    await trackVoiceEvent(buildVoiceEvent({
      eventType: "tts_succeeded",
      provider: "server",
      latencyMs: Date.now() - startedAt,
    }, telemetry));
  } catch (err) {
    await trackVoiceEvent(buildVoiceEvent({
      eventType: "tts_failed",
      provider: "server",
      latencyMs: Date.now() - startedAt,
      failureCode: errorToFailureCode(err, "server_tts_failed"),
    }, telemetry));
    throw err;
  }
}

export async function speakCommunicationPhrase(
  text: string,
  mode: VoiceCloneTtsMode | undefined,
  options?: {
    childId?: number;
    uiActionId?: string;
    emotion?: string;
    onServerUnavailable?: () => void;
  },
): Promise<void> {
  const m = mode ?? "off";
  if (m === "off") return;
  if (m === "browser") {
    const startedAt = Date.now();
    const telemetry = { childId: options?.childId, uiActionId: options?.uiActionId };
    await trackVoiceEvent(buildVoiceEvent({
      eventType: "tts_requested",
      provider: "browser",
    }, telemetry));
    try {
      await speakBrowserText(text);
      await trackVoiceEvent(buildVoiceEvent({
        eventType: "tts_succeeded",
        provider: "browser",
        latencyMs: Date.now() - startedAt,
      }, telemetry));
    } catch (err) {
      await trackVoiceEvent(buildVoiceEvent({
        eventType: "tts_failed",
        provider: "browser",
        latencyMs: Date.now() - startedAt,
        failureCode: errorToFailureCode(err, "browser_tts_failed"),
      }, telemetry));
    }
    return;
  }
  try {
    await speakServerTts(
      text,
      options?.emotion ? { emotion: options.emotion as VoiceSpeakInput["emotion"] } : undefined,
      { childId: options?.childId, uiActionId: options?.uiActionId },
    );
  } catch {
    options?.onServerUnavailable?.();
  }
}
