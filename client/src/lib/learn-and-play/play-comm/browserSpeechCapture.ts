import { MIC_SILENCE_TIMEOUT_MS } from "@shared/learn-and-play/play-comm";

export interface SpeechCaptureResult {
  transcript: string;
  confidence: number;
}

export interface SpeechCaptureHandle {
  stop: () => void;
}

type SpeechRecognitionCtor = new () => {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string; confidence: number }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

function recognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as Window & {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * One-shot capture. On error or empty result, ends without retry (never auto-retry).
 */
export function startBrowserSpeechCapture(handlers: {
  onResult: (result: SpeechCaptureResult) => void;
  onEndWithoutResult: () => void;
  silenceTimeoutMs?: number;
}): SpeechCaptureHandle {
  const Ctor = recognitionCtor();
  if (!Ctor) {
    handlers.onEndWithoutResult();
    return { stop: () => undefined };
  }

  let finished = false;
  let silenceTimer: ReturnType<typeof setTimeout> | null = null;
  const rec = new Ctor();
  rec.lang = "en-US";
  rec.interimResults = false;
  rec.maxAlternatives = 1;

  const clearSilenceTimer = () => {
    if (silenceTimer !== null) {
      clearTimeout(silenceTimer);
      silenceTimer = null;
    }
  };

  const abortRecognition = () => {
    try {
      rec.abort();
    } catch {
      /* ignore */
    }
  };

  const finishEmpty = () => {
    if (finished) return;
    finished = true;
    clearSilenceTimer();
    handlers.onEndWithoutResult();
  };

  rec.onresult = (ev) => {
    const alt = ev.results[0]?.[0];
    if (!alt?.transcript) {
      finishEmpty();
      return;
    }
    finished = true;
    clearSilenceTimer();
    handlers.onResult({
      transcript: alt.transcript,
      confidence: typeof alt.confidence === "number" ? alt.confidence : 1,
    });
  };
  rec.onerror = finishEmpty;
  rec.onend = () => {
    if (!finished) finishEmpty();
  };

  silenceTimer = setTimeout(() => {
    if (finished) return;
    abortRecognition();
    finishEmpty();
  }, handlers.silenceTimeoutMs ?? MIC_SILENCE_TIMEOUT_MS);

  try {
    rec.start();
  } catch {
    finishEmpty();
  }

  return {
    stop: () => {
      finished = true;
      clearSilenceTimer();
      abortRecognition();
    },
  };
}
