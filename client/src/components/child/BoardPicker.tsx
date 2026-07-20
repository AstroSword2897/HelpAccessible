import {
  boardsByFrequencyTier,
  FREQUENCY_TIER_LABELS,
  type AacBoard,
  type AacFrequencyTier,
} from "@shared/communicationBoards";
import { BOARD_PICKER_META } from "@/lib/aacTileIcons";
import { LayoutGrid } from "lucide-react";

const TIER_ORDER: AacFrequencyTier[] = ["daily", "sometimes", "rare"];

type BoardPickerProps = {
  enabledBoardIds: string[];
  activeBoardId: string;
  onChange: (boardId: string) => void;
};

/**
 * Visual board chooser — icon + name chips, not a dense select menu.
 */
export function BoardPicker({ enabledBoardIds, activeBoardId, onChange }: BoardPickerProps) {
  const grouped = boardsByFrequencyTier(enabledBoardIds);

  return (
    <div className="w-full space-y-3">
      {TIER_ORDER.map((tier) => {
        const boards: AacBoard[] = grouped[tier];
        if (boards.length === 0) return null;
        return (
          <div key={tier} className="space-y-2">
            <p className="px-0.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {FREQUENCY_TIER_LABELS[tier]}
            </p>
            <div className="flex flex-wrap gap-2">
              {boards.map((board) => {
                const meta = BOARD_PICKER_META[board.id];
                const Icon = meta?.icon ?? LayoutGrid;
                const selected = board.id === activeBoardId;
                return (
                  <button
                    key={board.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onChange(board.id)}
                    className={`inline-flex items-center gap-2 rounded-2xl border px-3 py-2.5 text-left transition-all duration-200 tablet-button-press focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${
                      selected
                        ? "border-primary/30 bg-primary text-primary-foreground shadow-sm"
                        : "border-border bg-white text-foreground hover:border-primary/25 hover:bg-sky-50/80"
                    }`}
                  >
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                        selected ? "bg-white/20" : "bg-muted"
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 ${selected ? "text-primary-foreground" : "text-primary"}`}
                        strokeWidth={1.8}
                        aria-hidden
                      />
                    </span>
                    <span className="text-sm font-semibold leading-none">{board.title}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
