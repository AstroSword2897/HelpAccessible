import { useCallback, useRef, useState } from "react";
import {
  confirmChildSegmentsForSend,
  createSpeechSession,
  latestSpokenSegment,
  rejectTranscript,
  speechCaptured,
  speechCaptureEndedWithoutResult,
  tapAacSymbol,
  tapHelpMeSayMore,
  tapMic,
  transcriptChipState,
  type HelpMeSayMoreSuggestion,
  type SpeechSession,
  type TranscriptChipState,
} from "@shared/learn-and-play/play-comm";
import { startBrowserSpeechCapture, type SpeechCaptureHandle } from "@/lib/learn-and-play/play-comm/browserSpeechCapture";

export interface UsePlayCommSpeechResult {
  session: SpeechSession;
  transcriptState: TranscriptChipState;
  spokenText: string | undefined;
  tapMic: () => void;
  tapAac: (symbolId: string) => void;
  tapSuggestion: (suggestion: HelpMeSayMoreSuggestion) => void;
  rejectTranscript: () => void;
  confirmForSend: () => SpeechSession;
  reset: () => void;
}

/**
 * Mic → transcript chip → optional AAC shadow + help_me_say_more.
 * Confidence < 0.4 never auto-retries or auto-sends.
 */
export function usePlayCommSpeech(): UsePlayCommSpeechResult {
  const [session, setSession] = useState<SpeechSession>(createSpeechSession);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const captureRef = useRef<SpeechCaptureHandle | null>(null);

  const stopCapture = useCallback(() => {
    captureRef.current?.stop();
    captureRef.current = null;
  }, []);

  const onTapMic = useCallback(() => {
    const current = sessionRef.current;
    if (current.state === "listening") {
      stopCapture();
      setSession(tapMic(current));
      return;
    }
    setSession(tapMic(current));
    captureRef.current = startBrowserSpeechCapture({
      onResult: (result) => {
        setSession((live) =>
          speechCaptured(live, { content: result.transcript, confidence: result.confidence }),
        );
        captureRef.current = null;
      },
      onEndWithoutResult: () => {
        setSession((live) => speechCaptureEndedWithoutResult(live));
        captureRef.current = null;
      },
    });
  }, [stopCapture]);

  const spoken = latestSpokenSegment(session);
  const chipState = transcriptChipState({
    sessionState: session.state,
    segment: spoken,
  });

  return {
    session,
    transcriptState: chipState,
    spokenText: spoken?.content,
    tapMic: onTapMic,
    tapAac: (symbolId: string) => setSession((s) => tapAacSymbol(s, symbolId)),
    tapSuggestion: (suggestion) => setSession((s) => tapHelpMeSayMore(s, suggestion)),
    rejectTranscript: () => {
      stopCapture();
      setSession((s) => rejectTranscript(s));
    },
    confirmForSend: () => {
      const next = confirmChildSegmentsForSend(sessionRef.current);
      setSession(next);
      return next;
    },
    reset: () => {
      stopCapture();
      setSession(createSpeechSession());
    },
  };
}
