export interface ContinueDraftChipProps {
  visible: boolean;
  onContinue: () => void;
  onDiscard: () => void;
}

/**
 * Appears when a persisted draft exists for this child/session.
 * Discard clears IndexedDB; Continue resumes editing.
 */
export function ContinueDraftChip({ visible, onContinue, onDiscard }: ContinueDraftChipProps) {
  if (!visible) return null;

  return (
    <div className="play-comm-continue-draft" role="status" data-testid="continue-draft-chip">
      <span className="play-comm-continue-draft__label">Continue your message?</span>
      <div className="play-comm-continue-draft__actions">
        <button
          type="button"
          className="play-comm-continue-draft__btn play-comm-continue-draft__btn--primary"
          onClick={onContinue}
        >
          Continue
        </button>
        <button
          type="button"
          className="play-comm-continue-draft__btn"
          onClick={onDiscard}
        >
          Discard
        </button>
      </div>
    </div>
  );
}
