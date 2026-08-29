import { useEffect, useState } from "react";
import {
  HELP_ME_SAY_MORE_EVENTS,
  type HelpMeSayMoreEventName,
  type HelpMeSayMoreSuggestion,
} from "@shared/learn-and-play/play-comm";

export interface HelpMeSayMoreTrayProps {
  suggestions: readonly HelpMeSayMoreSuggestion[];
  /** First tap offers an unconfirmed system_suggestion; second tap confirms. */
  onSelect: (suggestion: HelpMeSayMoreSuggestion) => void;
  onEvent?: (name: HelpMeSayMoreEventName, suggestion?: HelpMeSayMoreSuggestion) => void;
  pendingSuggestionId?: string | null;
  disabled?: boolean;
}

/**
 * help_me_say_more tray — never named corrections, fixes, or improvements.
 * At most 3 chips. system_suggestion requires a second explicit tap.
 */
export function HelpMeSayMoreTray({
  suggestions,
  onSelect,
  onEvent,
  pendingSuggestionId = null,
  disabled = false,
}: HelpMeSayMoreTrayProps) {
  const [localPending, setLocalPending] = useState<string | null>(null);
  const pending = pendingSuggestionId ?? localPending;
  const chips = suggestions.slice(0, 3);
  const shownCount = chips.length;

  useEffect(() => {
    if (shownCount > 0) onEvent?.(HELP_ME_SAY_MORE_EVENTS.shown);
  }, [shownCount, onEvent]);

  if (chips.length === 0) return null;

  return (
    <div
      className="play-comm-help-me-say-more"
      data-testid="help_me_say_more"
      data-event-family="help_me_say_more"
    >
      <p className="play-comm-help-me-say-more__title">Help me say more</p>
      <ul className="play-comm-help-me-say-more__list">
        {chips.map((suggestion) => {
          const waiting = pending === suggestion.id;
          return (
            <li key={suggestion.id}>
              <button
                type="button"
                className={
                  waiting
                    ? "play-comm-help-me-say-more__chip play-comm-help-me-say-more__chip--pending"
                    : "play-comm-help-me-say-more__chip"
                }
                data-suggestion-id={suggestion.id}
                data-from-functional-support={suggestion.fromFunctionalSupport ? "1" : "0"}
                disabled={disabled}
                onClick={() => {
                  if (pendingSuggestionId == null) {
                    setLocalPending(waiting ? null : suggestion.id);
                  }
                  onEvent?.(
                    waiting ? HELP_ME_SAY_MORE_EVENTS.confirmed : HELP_ME_SAY_MORE_EVENTS.offered,
                    suggestion,
                  );
                  onSelect(suggestion);
                }}
              >
                {waiting ? `Use this: ${suggestion.text}` : suggestion.text}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
