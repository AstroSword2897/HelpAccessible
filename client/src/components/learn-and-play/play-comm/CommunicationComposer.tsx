import { useMemo, useState } from "react";
import { getCore40Symbol } from "@shared/learn-and-play/play-comm";
import type { UsePlayCommDraftResult } from "@/hooks/learn-and-play/usePlayCommDraft";
import { ContinueDraftChip } from "./ContinueDraftChip";

export interface CommunicationComposerProps {
  draftApi: UsePlayCommDraftResult;
  /** Called with typed text + symbol ids; resolve true on successful send to clear draft. */
  onSend?: (payload: { typedText: string; symbolIds: string[] }) => boolean | Promise<boolean>;
  disabled?: boolean;
}

/**
 * Basic composer: typed text + Core 40 symbols only (no mic).
 * Quiet Palette + 64px touch targets. Clears draft only on successful send or discard.
 */
export function CommunicationComposer({
  draftApi,
  onSend,
  disabled = false,
}: CommunicationComposerProps) {
  const {
    draft,
    ready,
    restored,
    setTypedText,
    removeLastSymbol,
    continueDraft,
    discard,
    clearAfterSuccessfulSend,
  } = draftApi;
  const [sending, setSending] = useState(false);

  const symbolLabels = useMemo(
    () =>
      draft.symbolIds.map((id) => ({
        id,
        label: getCore40Symbol(id)?.label ?? id,
      })),
    [draft.symbolIds],
  );

  const canSend =
    ready && !disabled && !sending && (draft.typedText.trim().length > 0 || draft.symbolIds.length > 0);

  async function handleSend() {
    if (!canSend) return;
    setSending(true);
    try {
      const payload = { typedText: draft.typedText, symbolIds: [...draft.symbolIds] };
      const ok = onSend ? await onSend(payload) : true;
      if (ok) await clearAfterSuccessfulSend();
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="play-comm-composer" data-testid="communication-composer">
      <ContinueDraftChip
        visible={restored}
        onContinue={continueDraft}
        onDiscard={() => void discard()}
      />

      <div className="play-comm-composer__symbols" aria-label="Symbols in draft">
        {symbolLabels.length === 0 ? (
          <p className="play-comm-composer__hint">Add Core 40 symbols from the drawer</p>
        ) : (
          <ul className="play-comm-composer__symbol-list">
            {symbolLabels.map((s, index) => (
              <li key={`${s.id}:${index}`} className="play-comm-composer__symbol-chip">
                {s.label}
              </li>
            ))}
          </ul>
        )}
        {draft.symbolIds.length > 0 ? (
          <button
            type="button"
            className="play-comm-composer__icon-btn"
            aria-label="Remove last symbol"
            disabled={disabled || sending}
            onClick={removeLastSymbol}
          >
            ⌫
          </button>
        ) : null}
      </div>

      <label className="play-comm-composer__label" htmlFor="play-comm-typed">
        Type your message
      </label>
      <textarea
        id="play-comm-typed"
        className="play-comm-composer__textarea"
        rows={2}
        value={draft.typedText}
        disabled={!ready || disabled || sending || restored}
        placeholder="Type here…"
        onChange={(e) => setTypedText(e.target.value)}
      />

      <div className="play-comm-composer__actions">
        <button
          type="button"
          className="play-comm-composer__btn play-comm-composer__btn--secondary"
          disabled={!ready || disabled || sending || (!draft.typedText && !draft.symbolIds.length)}
          onClick={() => void discard()}
        >
          Discard
        </button>
        <button
          type="button"
          className="play-comm-composer__btn play-comm-composer__btn--primary"
          disabled={!canSend || restored}
          onClick={() => void handleSend()}
        >
          {sending ? "Sending…" : "Send"}
        </button>
      </div>
    </div>
  );
}
