import {
  TRANSCRIPT_CHIP_COPY,
  type TranscriptChipState,
} from "@shared/learn-and-play/play-comm";

export interface TranscriptChipProps {
  state: TranscriptChipState;
  text?: string;
  onConfirm?: () => void;
}

export function TranscriptChip({ state, text, onConfirm }: TranscriptChipProps) {
  const label =
    state === "low-confidence"
      ? TRANSCRIPT_CHIP_COPY.lowConfidence
      : state === "unconfirmed"
        ? TRANSCRIPT_CHIP_COPY.unconfirmed
        : null;

  return (
    <div
      className={`play-comm-transcript-chip play-comm-transcript-chip--${state}`}
      data-testid="transcript-chip"
      data-state={state}
    >
      {state === "listening" ? (
        <span className="play-comm-transcript-chip__pulse" aria-label="Listening" />
      ) : (
        <button
          type="button"
          className="play-comm-transcript-chip__text"
          onClick={state === "confirmed" ? undefined : onConfirm}
        >
          {text}
        </button>
      )}
      {label ? <span className="play-comm-transcript-chip__tag">{label}</span> : null}
    </div>
  );
}
