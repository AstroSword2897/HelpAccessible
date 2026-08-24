import {
  DEFAULT_FAST_SUPPORT_TRAY,
  type DefaultSupportTrayItem,
} from "@shared/learn-and-play/play-comm";

export interface FastSupportTrayProps {
  items?: readonly DefaultSupportTrayItem[];
  disabled?: boolean;
  onSelect: (item: DefaultSupportTrayItem) => void;
}

/**
 * Fast Support tray — replaces the 2-button Break/Stop strip.
 * Existing ids map to onLearnerSupport via the caller; new ids POST functional_support_events.
 */
export function FastSupportTray({
  items = DEFAULT_FAST_SUPPORT_TRAY,
  disabled = false,
  onSelect,
}: FastSupportTrayProps) {
  return (
    <footer
      className="play-comm-fast-support"
      aria-label="Fast support"
      data-testid="fast-support-tray"
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className="play-comm-fast-support__btn"
          data-response-id={item.id}
          data-learner-action={item.learnerSupportAction ?? ""}
          disabled={disabled}
          onClick={() => onSelect(item)}
        >
          {item.label}
        </button>
      ))}
    </footer>
  );
}
