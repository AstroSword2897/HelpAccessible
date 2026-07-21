import {
  boardsByFrequencyTier,
  FREQUENCY_TIER_LABELS,
  type AacBoard,
  type AacFrequencyTier,
} from "@shared/communicationBoards";
import { BOARD_PICKER_META, ICON_ORB_TONES } from "@/lib/aacTileIcons";
import { LayoutGrid } from "lucide-react";
import type { CSSProperties } from "react";

const TIER_ORDER: AacFrequencyTier[] = ["daily", "sometimes", "rare"];

type BoardPickerProps = {
  enabledBoardIds: string[];
  activeBoardId: string;
  onChange: (boardId: string) => void;
};

/**
 * Neutral board chips — color lives only in the 3D icon orb.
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
            <p className="px-0.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
              {FREQUENCY_TIER_LABELS[tier]}
            </p>
            <div className="flex flex-wrap gap-2">
              {boards.map((board) => {
                const meta = BOARD_PICKER_META[board.id];
                const Icon = meta?.icon ?? LayoutGrid;
                const orb = meta?.orb ?? ICON_ORB_TONES[0]!;
                const selected = board.id === activeBoardId;
                const orbStyle: CSSProperties = {
                  ["--orb-a" as string]: orb.a,
                  ["--orb-b" as string]: orb.b,
                  ["--orb-glow" as string]: orb.glow,
                };
                return (
                  <button
                    key={board.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onChange(board.id)}
                    className={`inline-flex items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-left transition-all duration-200 tablet-button-press focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${
                      selected
                        ? "border-slate-800 bg-slate-800 text-white shadow-md"
                        : "border-slate-200/90 bg-white text-slate-800 shadow-sm hover:border-slate-300 hover:shadow-md"
                    }`}
                  >
                    <span className="aac-icon-orb h-8 w-8 rounded-xl shrink-0" style={orbStyle}>
                      <span className="aac-icon-orb__face" aria-hidden />
                      <span className="aac-icon-orb__content">
                        <Icon className="h-4 w-4 text-slate-800" strokeWidth={1.9} aria-hidden />
                      </span>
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
