export interface QuietModeToggleProps {
  active: boolean;
  disabled?: boolean;
  onToggle: () => void;
}

/**
 * Quiet Mode toggle — client overlay only. Does not emit adaptive events.
 */
export function QuietModeToggle({ active, disabled = false, onToggle }: QuietModeToggleProps) {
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
