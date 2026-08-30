export interface QuietModeToggleProps {
  active: boolean;
  disabled?: boolean;
  onToggle: () => void;
  /** When true, calm mode is fixed on — render a status label instead of a toggle. */
  readOnly?: boolean;
}

/**
 * Quiet Mode control — client overlay only. Does not emit adaptive events.
 * On LAP surfaces calm mode is read-only (always on).
 */
export function QuietModeToggle({
  active,
  disabled = false,
  onToggle,
  readOnly = false,
}: QuietModeToggleProps) {
  if (readOnly) {
    return (
      <span
        className="play-comm-quiet-indicator"
        data-testid="quiet-mode-indicator"
        aria-live="polite"
      >
        Calm mode
      </span>
    );
  }
  return (
    <button
      type="button"
      className="play-comm-quiet-toggle"
      aria-pressed={active}
      data-testid="quiet-mode-toggle"
      disabled={disabled}
      onClick={onToggle}
    >
      {active ? "Quiet Mode on" : "Quiet Mode"}
    </button>
  );
}
