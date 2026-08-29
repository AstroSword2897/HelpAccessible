import { REPAIR_ACTIONS, REPAIR_RIBBON_DISABLED } from "@shared/learn-and-play/play-comm";

export interface RepairRibbonProps {
  onAction: (actionId: string) => void;
}

/** Fixed-order repair ribbon. Never disabled, never reordered. */
export function RepairRibbon({ onAction }: RepairRibbonProps) {
  return (
    <nav className="play-comm-shell__repair" aria-label="Repair" data-testid="repair-ribbon">
      {REPAIR_ACTIONS.map((action) => (
        <button
          key={action.id}
          type="button"
          className="play-comm-shell__repair-btn"
          data-action-id={action.id}
          disabled={REPAIR_RIBBON_DISABLED}
          onClick={() => onAction(action.id)}
        >
          {action.copy}
        </button>
      ))}
    </nav>
  );
}
