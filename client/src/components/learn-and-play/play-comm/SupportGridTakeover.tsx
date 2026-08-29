import { useState } from "react";
import {
  DEFAULT_FAST_SUPPORT_TRAY,
  type FunctionalSupportPlan,
} from "@shared/learn-and-play/play-comm";

export const SUPPORT_GRID_MIN_CELLS = 4;
export const SUPPORT_GRID_MAX_CELLS = 10;

export interface SupportGridCell {
  id: string;
  label: string;
}

export interface SupportGridTakeoverProps {
  /** Explicitly selected plan. When absent, defaults.ts drives the cells. */
  plan?: FunctionalSupportPlan;
  onSelect: (cell: SupportGridCell) => void;
  onClose?: () => void;
}

function gridCells(plan: FunctionalSupportPlan | undefined): SupportGridCell[] {
  const cells: SupportGridCell[] = (plan?.approvedResponses ?? [])
    .slice(0, SUPPORT_GRID_MAX_CELLS)
    .map((response) => ({ id: response.id, label: response.label }));
  for (const item of DEFAULT_FAST_SUPPORT_TRAY) {
    if (cells.length >= SUPPORT_GRID_MIN_CELLS) break;
    if (cells.some((cell) => cell.id === item.id)) continue;
    cells.push({ id: item.id, label: item.label });
  }
  return cells;
}

/**
 * Plan-driven 4–10 cell grid. Immediate soft checkmark (<100ms CSS).
 * Never infers context; caller must pass an explicitly selected plan.
 */
export function SupportGridTakeover({ plan, onSelect, onClose }: SupportGridTakeoverProps) {
  const [checked, setChecked] = useState<Record<string, number>>({});
  const cells = gridCells(plan);

  return (
    <div
      className="play-comm-support-grid"
      data-testid="support-grid-takeover"
      data-context={plan?.context ?? "defaults"}
      data-cell-count={cells.length}
    >
      <div className="play-comm-support-grid__header">
        <p className="play-comm-support-grid__title">I NEED…</p>
        {onClose ? (
          <button type="button" className="play-comm-support-grid__close" onClick={onClose}>
            Close
          </button>
        ) : null}
      </div>
      <ul className="play-comm-support-grid__list">
        {cells.map((cell) => (
          <li key={cell.id}>
            <button
              type="button"
              className="play-comm-support-grid__cell"
              data-response-id={cell.id}
              onClick={() => {
                setChecked((prev) => ({ ...prev, [cell.id]: (prev[cell.id] ?? 0) + 1 }));
                onSelect(cell);
              }}
            >
              {cell.label}
              {(checked[cell.id] ?? 0) > 0 ? (
                <span className="play-comm-support-grid__check" aria-hidden="true">
                  ✓
                </span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
