import {
  DEFAULT_FAST_SUPPORT_TRAY,
  type DefaultSupportTrayItem,
} from "@shared/learn-and-play/play-comm";

export interface FastSupportTrayProps {
  items?: readonly DefaultSupportTrayItem[];
  disabled?: boolean;
  onSelect: (item: DefaultSupportTrayItem) => void;
}

const SUPPORT_GLYPH: Record<string, string> = {
  break: "☕",
  stop: "✋",
  help: "🙋",
  more_time: "⏳",
  pause: "⏸️",
  quiet: "🤫",
  space: "🫧",
  different_way: "↻",
};

const SUPPORT_TONE: Record<string, string> = {
  break: "sky",
  stop: "rose",
  help: "amber",
  more_time: "violet",
  pause: "slate",
  quiet: "teal",
  space: "mint",
  different_way: "peach",
};

/**
 * Fast Support tray — the always-on learner communication strip.
 * Break / Stop / Help and the rest stay one tap away without crowding the activity.
 */
export function FastSupportTray({
  items = DEFAULT_FAST_SUPPORT_TRAY,
  disabled = false,
  onSelect,
}: FastSupportTrayProps) {
  return (
    <footer
      className="play-comm-fast-support"
      aria-label="Say what you need"
      data-testid="fast-support-tray"
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className="play-comm-fast-support__btn"
          data-response-id={item.id}
          data-learner-action={item.learnerSupportAction ?? ""}
          data-tone={SUPPORT_TONE[item.id] ?? "slate"}
          disabled={disabled}
          onClick={() => onSelect(item)}
        >
          <span className="play-comm-fast-support__glyph" aria-hidden>
            {SUPPORT_GLYPH[item.id] ?? "•"}
          </span>
          <span className="play-comm-fast-support__label">{item.label}</span>
        </button>
      ))}
    </footer>
  );
}
