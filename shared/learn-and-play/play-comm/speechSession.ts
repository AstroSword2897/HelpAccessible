import type { MessageSegment } from "./types";
import type { HelpMeSayMoreSuggestion } from "./helpMeSayMore";

export const LOW_CONFIDENCE_THRESHOLD = 0.4 as const;

/** Silence for this long ends capture and returns to idle — never an error, never a retry. */
export const MIC_SILENCE_TIMEOUT_MS = 8000 as const;

export type SpeechSessionState = "idle" | "listening" | "transcript_unconfirmed";

export type TranscriptChipState = "listening" | "unconfirmed" | "confirmed" | "low-confidence";

export const TRANSCRIPT_CHIP_COPY = {
  unconfirmed: "not sent yet",
  lowConfidence: "might not be exact — check it",
} as const;

export interface SpeechSession {
  state: SpeechSessionState;
  segments: MessageSegment[];
  /** First tap on a help_me_say_more chip; second tap confirms. */
  pendingSuggestionId: string | null;
}

export function createSpeechSession(): SpeechSession {
  return { state: "idle", segments: [], pendingSuggestionId: null };
}

function nowIso(now?: string): string {
  return now ?? new Date().toISOString();
}

/** IDLE → LISTENING. Listening again cancels to idle (never auto-retries). */
export function tapMic(session: SpeechSession): SpeechSession {
  if (session.state === "listening") {
    return { ...session, state: "idle" };
  }
  return { ...session, state: "listening" };
}

/**
 * Speech captured while LISTENING → TRANSCRIPT_UNCONFIRMED.
 * Confidence < 0.4 never auto-retries or auto-sends; it only labels the chip.
 */
export function speechCaptured(
  session: SpeechSession,
  args: { content: string; confidence?: number; id?: string; now?: string },
): SpeechSession {
  if (session.state !== "listening") return session;
  const capturedAt = nowIso(args.now);
  const segment: MessageSegment = {
    id: args.id ?? `spoken:${capturedAt}`,
    modality: "spoken",
    content: args.content,
    author: "child",
    status: "unconfirmed",
    confidence: args.confidence,
    capturedAt,
  };
  return {
    state: "transcript_unconfirmed",
    segments: [...session.segments, segment],
    pendingSuggestionId: session.pendingSuggestionId,
  };
}

/** Recognition failed / user cancelled — return to idle. Never auto-retry. */
export function speechCaptureEndedWithoutResult(session: SpeechSession): SpeechSession {
  if (session.state !== "listening") return session;
  return { ...session, state: "idle" };
}

/** Branch B: tap an AAC shadow symbol — new unconfirmed child AAC segment. */
export function tapAacSymbol(
  session: SpeechSession,
  symbolId: string,
  args?: { id?: string; now?: string },
): SpeechSession {
  if (!symbolId) return session;
  const capturedAt = nowIso(args?.now);
  const segment: MessageSegment = {
    id: args?.id ?? `aac:${capturedAt}:${symbolId}`,
    modality: "aac_symbol",
    symbolIds: [symbolId],
    author: "child",
    status: "unconfirmed",
    capturedAt,
  };
  return {
    ...session,
    segments: [...session.segments, segment],
  };
}

/**
 * Branch C: first tap adds an unconfirmed system_suggestion; second explicit
 * tap on the same chip confirms it. The original spoken segment is untouched.
 */
export function tapHelpMeSayMore(
  session: SpeechSession,
  suggestion: HelpMeSayMoreSuggestion,
  args?: { now?: string },
): SpeechSession {
  const existing = session.segments.find((s) => s.id === suggestion.id);
  if (existing) {
    if (session.pendingSuggestionId === suggestion.id && existing.status === "unconfirmed") {
      return {
        ...session,
        pendingSuggestionId: null,
        segments: session.segments.map((s) =>
          s.id === suggestion.id ? { ...s, status: "confirmed" as const } : s,
        ),
      };
    }
    return session;
  }
  const capturedAt = nowIso(args?.now);
  const segment: MessageSegment = {
    id: suggestion.id,
    modality: "precomposed_phrase",
    content: suggestion.text,
    author: "system_suggestion",
    status: "unconfirmed",
    capturedAt,
  };
  return {
    ...session,
    pendingSuggestionId: suggestion.id,
    segments: [...session.segments, segment],
  };
}

/**
 * Branch A / B Send: confirm child-authored unconfirmed segments.
 * Unconfirmed system_suggestion chips are left unconfirmed (need second tap).
 */
export function confirmChildSegmentsForSend(session: SpeechSession): SpeechSession {
  return {
    ...session,
    state: "idle",
    pendingSuggestionId: null,
    segments: session.segments.map((s) =>
      s.author === "child" && s.status === "unconfirmed" ? { ...s, status: "confirmed" as const } : s,
    ),
  };
}

/**
 * Child rejects the transcript ("Not that"): drop the unconfirmed spoken
 * segment and return to idle. Never auto-retries the mic.
 */
export function rejectTranscript(session: SpeechSession): SpeechSession {
  const spoken = latestSpokenSegment(session);
  if (!spoken || spoken.status === "confirmed") return session;
  return {
    ...session,
    state: "idle",
    segments: session.segments.filter((s) => s.id !== spoken.id),
  };
}

export function clearSpeechSession(): SpeechSession {
  return createSpeechSession();
}

export function latestSpokenSegment(session: SpeechSession): MessageSegment | undefined {
  for (let i = session.segments.length - 1; i >= 0; i--) {
    const seg = session.segments[i];
    if (seg?.modality === "spoken") return seg;
  }
  return undefined;
}

export function transcriptChipState(args: {
  sessionState: SpeechSessionState;
  segment?: MessageSegment;
}): TranscriptChipState {
  if (args.sessionState === "listening" && !args.segment) return "listening";
  const segment = args.segment;
  if (!segment) return "unconfirmed";
  if (segment.status === "confirmed") return "confirmed";
  if (
    segment.status === "unconfirmed" &&
    typeof segment.confidence === "number" &&
    segment.confidence < LOW_CONFIDENCE_THRESHOLD
  ) {
    return "low-confidence";
  }
  return "unconfirmed";
}
