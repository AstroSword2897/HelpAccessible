import {
  boardsByFrequencyTier,
  FREQUENCY_TIER_LABELS,
  type AacBoard,
  type AacFrequencyTier,
} from "@shared/communicationBoards";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const TIER_ORDER: AacFrequencyTier[] = ["daily", "sometimes", "rare"];

type BoardPickerProps = {
  enabledBoardIds: string[];
  activeBoardId: string;
  onChange: (boardId: string) => void;
};

export function BoardPicker({ enabledBoardIds, activeBoardId, onChange }: BoardPickerProps) {
  const grouped = boardsByFrequencyTier(enabledBoardIds);

  return (
    <Select value={activeBoardId} onValueChange={onChange}>
      <SelectTrigger className="w-full max-w-xs bg-white/90 border-slate-200">
        <SelectValue placeholder="Choose board" />
      </SelectTrigger>
      <SelectContent>
        {TIER_ORDER.map((tier) => {
          const boards: AacBoard[] = grouped[tier];
          if (boards.length === 0) return null;
          return (
            <SelectGroup key={tier}>
              <SelectLabel>{FREQUENCY_TIER_LABELS[tier]}</SelectLabel>
              {boards.map((board) => (
                <SelectItem key={board.id} value={board.id}>
                  {board.title}
                </SelectItem>
              ))}
            </SelectGroup>
          );
        })}
      </SelectContent>
    </Select>
  );
}
