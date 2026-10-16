/**
 * Tablet-side speech output.
 * - `browser`: Web Speech API
 * - `server`: POST /api/voice/speak/stream (falls back to /api/voice/speak) → Coqui XTTS proxy
 *
 * Latency telemetry is time-to-first-audio (TTFA), not full utterance duration.
 */
import { api, VOICE_TELEMETRY_MAX_LATENCY_MS } from "@shared/routes";
import type { VoiceCloneTtsMode } from "@shared/schema";
import type { VoiceAnalyticsEventInput, VoiceSpeakInput } from "@shared/routes";
import { prepareSpeakableText } from "@/lib/prepareSpeakableText";
import { getVoiceTelemetryQueue } from "@/lib/voiceTelemetryQueue";

const VOICE_UI_ACTION_ID = "aacSpeakButton";

/** Stable ids recorded on voice telemetry — keep in sync with tablet call sites. */
export const VOICE_UI_ACTION_LABELS: Record<string, string> = {
  aacSpeakButton: "Generic speak",
  boardTileTap: "Board tile tap",
  messageBarSpeak: "Message bar Speak",
  painScaleCompose: "Pain scale compose",
  voiceEnrollmentSave: "Voice enrollment save",
  voiceEnrollmentRemove: "Voice enrollment remove",
  voiceEnrollmentWizard: "Voice enrollment wizard",
};

export function humanizeVoiceUiAction(uiActionId: string | null | undefined): string {
  if (!uiActionId) return "Unknown source";
  return (
    VOICE_UI_ACTION_LABELS[uiActionId] ??
    uiActionId
      .replace(/([A-Z])/g, " $1")
      .replace(/^./, (c) => c.toUpperCase())
      .trim()
  );
}

export type VoiceTelemetryContext = {
  childId?: number;
  uiActionId?: string;
  /**
   * VERIFY-6: true only when the child's caregiver has consented to voice analytics
   * (communicationBoard.voice.caregiverConsentAt). Without it no voice event is created on the device.
   */
  telemetryConsented?: boolean;
};

/** Passed to onServerUnavailable. requestedAt is Date.now() when the phrase was requested. */
export type ServerSpeechFailure = { cause: unknown; requestedAt: number };

function buildVoiceEvent(
  event: Omit<VoiceAnalyticsEventInput, "childId" | "uiActionId">,
  telemetry?: VoiceTelemetryContext,
): VoiceAnalyticsEventInput | null {
  // VERIFY-6: no consent, no event. Speech itself never depends on this.
  if (telemetry?.telemetryConsented !== true) return null;
  return {
    ...event,
    ...(telemetry?.childId != null ? { childId: telemetry.childId } : {}),
    uiActionId: telemetry?.uiActionId ?? VOICE_UI_ACTION_ID,
  };
}

/** Never block speech on telemetry. The queue stores the event and re-sends it until the server answers (AUX-60). */
function trackVoiceEvent(event: VoiceAnalyticsEventInput | null): void {
  if (!event) return;
  void getVoiceTelemetryQueue().enqueue(event);
}

/**
 * ms since startedAt, capped at VOICE_TELEMETRY_MAX_LATENCY_MS: the server refuses larger values,
 * so a slower attempt is recorded as the cap (meaning "at least this long") instead of being lost.
 */
function elapsedMs(startedAt: number): number {
  return Math.min(VOICE_TELEMETRY_MAX_LATENCY_MS, Math.max(0, Date.now() - startedAt));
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

/** Server layered prep (exceptions + G2P); falls back to local acronyms-only. */
export async function fetchSpeakableText(
  text: string,
  childId?: number,
): Promise<{ speakable: string; g2pTokens: string[] }> {
  try {
    const res = await fetch(api.voicePrepareSpeakable.path, {
      method: api.voicePrepareSpeakable.method,
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        ...(childId != null ? { childId } : {}),
      }),
    });
    if (res.ok) {
      const body = (await res.json()) as { speakable?: string; g2pTokens?: string[] };
      if (body.speakable?.trim()) {
        return { speakable: body.speakable, g2pTokens: body.g2pTokens ?? [] };
      }
    }
  } catch {
    /* offline / unauthorized — local thin fallback */
  }
  return { speakable: prepareSpeakableText(text), g2pTokens: [] };
}

/**
 * Warm the Coqui model so the first Speak isn’t a multi-second cold load.
 * Safe to call repeatedly; voice service no-ops if already loaded.
 */
export async function warmVoiceService(): Promise<void> {
  try {
    await fetch(api.voiceWarmup.path, {
      method: api.voiceWarmup.method,
      credentials: "include",
    });
  } catch {
    /* offline — ignore */
  }
}

export async function speakBrowserText(
  text: string,
  opts?: {
    prepared?: boolean;
    childId?: number;
    /** Called when audio starts (for TTFA). An 80 ms timer stands in for engines that skip onstart. */
    onStart?: () => void;
    /**
     * Called once when the engine confirms speech: its onstart event, or onend if it never sent onstart.
     * Never from the 80 ms timer and never after an error, so it reports only speech that happened.
     */
    onSpeechStarted?: () => void;
  },
): Promise<void> {
  if (typeof window === "undefined" || !window.speechSynthesis) {
    return Promise.reject(new Error("Browser speech unsupported"));
  }
  const speakable = opts?.prepared
    ? text.trim()
    : (await fetchSpeakableText(text, opts?.childId)).speakable;
  if (!speakable) return;

  window.speechSynthesis.cancel();
  return new Promise<void>((resolve, reject) => {
    const u = new SpeechSynthesisUtterance(speakable);
    u.rate = speakable.length > 48 ? 0.84 : 0.9;
    u.pitch = 1;
    let started = false;
    let confirmed = false;
    let failed = false;
    // onStart fires at most once, never after an error, and always before a successful end.
    const markStart = () => {
      if (started || failed) return;
      started = true;
      opts?.onStart?.();
    };
    const confirmSpeech = () => {
      if (confirmed || failed) return;
      confirmed = true;
      opts?.onSpeechStarted?.();
    };
    u.onstart = () => {
      markStart();
      confirmSpeech();
    };
    u.onend = () => {
      markStart();
      confirmSpeech();
      resolve();
    };
    u.onerror = () => {
      failed = true;
      reject(new Error("Browser speech failed"));
    };
    window.speechSynthesis.speak(u);
    // Some engines skip onstart for very short phrases.
    window.setTimeout(markStart, 80);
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

/** Decode AUX1-framed stream; invokes onFirstAudio when the first chunk is scheduled. */
async function playAuxelTtsStream(
  body: ReadableStream<Uint8Array> | null,
  onFirstAudio?: () => void,
): Promise<void> {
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
  let first = true;
  const sources: AudioBufferSourceNode[] = [];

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
    if (first) {
      first = false;
      onFirstAudio?.();
    }
    playhead = start + buf.duration;
    sources.push(src);
  }

  // Wait until scheduled audio finishes so callers don't overlap utterances.
  const waitMs = Math.max(0, (playhead - audioCtx.currentTime) * 1000);
  await new Promise<void>((resolve) => {
    window.setTimeout(resolve, waitMs + 40);
  });
  void audioCtx.close().catch(() => {});
}

async function playBufferedWav(res: Response, onFirstAudio?: () => void): Promise<void> {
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
    audio.onplaying = () => onFirstAudio?.();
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
  const trimmed = text.trim();
  if (!trimmed) return;

  const payload = {
    text: trimmed,
    childId: telemetry?.childId,
    ...options,
  } satisfies VoiceSpeakInput;
  const startedAt = Date.now();
  let reportedTtfa = false;
  const markFirstAudio = () => {
    if (reportedTtfa) return;
    reportedTtfa = true;
    trackVoiceEvent(
      buildVoiceEvent(
        {
          eventType: "tts_succeeded",
          provider: "server",
          latencyMs: elapsedMs(startedAt),
        },
        telemetry,
      ),
    );
  };

  trackVoiceEvent(
    buildVoiceEvent(
      {
        eventType: "tts_requested",
        provider: "server",
      },
      telemetry,
    ),
  );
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
        await playAuxelTtsStream(streamRes.body, markFirstAudio);
        if (!reportedTtfa) markFirstAudio();
        return;
      } catch (err) {
        trackVoiceEvent(
          buildVoiceEvent(
            {
              eventType: "fallback_used",
              provider: "server",
              failureCode: errorToFailureCode(err, "stream_decode_failed"),
            },
            telemetry,
          ),
        );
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
    await playBufferedWav(bufRes, markFirstAudio);
    if (!reportedTtfa) markFirstAudio();
  } catch (err) {
    trackVoiceEvent(
      buildVoiceEvent(
        {
          eventType: "tts_failed",
          provider: "server",
          latencyMs: elapsedMs(startedAt),
          failureCode: errorToFailureCode(err, "server_tts_failed"),
        },
        telemetry,
      ),
    );
    throw err;
  }
}

export async function speakCommunicationPhrase(
  text: string,
  mode: VoiceCloneTtsMode | undefined,
  options?: {
    childId?: number;
    uiActionId?: string;
    /** VERIFY-6: see VoiceTelemetryContext.telemetryConsented. */
    telemetryConsented?: boolean;
    emotion?: string;
    /** Server voice failed; pass to fallbackToBrowserSpeech so the fallback is spoken and recorded together. */
    onServerUnavailable?: (failure: ServerSpeechFailure) => void;
    /** Called after speech with tokens that used G2P (for caregiver Fix UI). */
    onPrepared?: (info: { displayText: string; speakable: string; g2pTokens: string[] }) => void;
  },
): Promise<void> {
  const m = mode ?? "off";
  if (m === "off") return;

  const telemetry = {
    childId: options?.childId,
    uiActionId: options?.uiActionId,
    telemetryConsented: options?.telemetryConsented,
  };

  if (m === "browser") {
    const startedAt = Date.now();
    let reportedTtfa = false;
    trackVoiceEvent(
      buildVoiceEvent(
        {
          eventType: "tts_requested",
          provider: "browser",
        },
        telemetry,
      ),
    );
    try {
      // Local prep is sync — start speech immediately. Server prep runs in background for Fix UI.
      const localSpeakable = prepareSpeakableText(text);
      void fetchSpeakableText(text, options?.childId).then((prepared) => {
        options?.onPrepared?.({
          displayText: text,
          speakable: prepared.speakable,
          g2pTokens: prepared.g2pTokens,
        });
      });
      await speakBrowserText(localSpeakable, {
        prepared: true,
        onStart: () => {
          if (reportedTtfa) return;
          reportedTtfa = true;
          trackVoiceEvent(
            buildVoiceEvent(
              {
                eventType: "tts_succeeded",
                provider: "browser",
                latencyMs: elapsedMs(startedAt),
              },
              telemetry,
            ),
          );
        },
      });
      if (!reportedTtfa) {
        trackVoiceEvent(
          buildVoiceEvent(
            {
              eventType: "tts_succeeded",
              provider: "browser",
              latencyMs: elapsedMs(startedAt),
            },
            telemetry,
          ),
        );
      }
    } catch (err) {
      trackVoiceEvent(
        buildVoiceEvent(
          {
            eventType: "tts_failed",
            provider: "browser",
            latencyMs: elapsedMs(startedAt),
            failureCode: errorToFailureCode(err, "browser_tts_failed"),
          },
          telemetry,
        ),
      );
    }
    return;
  }

  // Server path: Node already runs prepareSpeakableForChild — don't block on a client round-trip.
  void fetchSpeakableText(text, options?.childId).then((prepared) => {
    options?.onPrepared?.({
      displayText: text,
      speakable: prepared.speakable,
      g2pTokens: prepared.g2pTokens,
    });
  });

  const requestedAt = Date.now();
  try {
    await speakServerTts(
      text,
      options?.emotion ? { emotion: options.emotion as VoiceSpeakInput["emotion"] } : undefined,
      telemetry,
    );
  } catch (cause) {
    options?.onServerUnavailable?.({ cause, requestedAt });
  }
}

/**
 * Speaks with the browser after the server voice failed, and records what happened (AUX-60):
 *   fallback_used (provider "browser") when the engine confirms speech (onstart, or onend without it);
 *     failureCode is the server failure's code
 *   tts_failed (provider "browser") when browser speech errors or is unsupported
 * latencyMs runs from failure.requestedAt, so it is how long the child waited. Never rejects.
 */
export async function fallbackToBrowserSpeech(
  text: string,
  failure: ServerSpeechFailure,
  telemetry: VoiceTelemetryContext,
): Promise<void> {
  try {
    await speakBrowserText(text, {
      childId: telemetry.childId,
      // Not onStart: its 80 ms timer can fire before any audio, and a later error would then count a
      // fallback the child never heard.
      onSpeechStarted: () =>
        trackVoiceEvent(
          buildVoiceEvent(
            {
              eventType: "fallback_used",
              provider: "browser",
              latencyMs: elapsedMs(failure.requestedAt),
              failureCode: errorToFailureCode(failure.cause, "server_tts_failed"),
            },
            telemetry,
          ),
        ),
    });
  } catch (err) {
    trackVoiceEvent(
      buildVoiceEvent(
        {
          eventType: "tts_failed",
          provider: "browser",
          latencyMs: elapsedMs(failure.requestedAt),
          failureCode: errorToFailureCode(err, "browser_tts_failed"),
        },
        telemetry,
      ),
    );
  }
}
