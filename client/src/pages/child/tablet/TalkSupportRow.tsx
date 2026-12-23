import {
  talkSupportWords,
  type TalkSupportWord,
} from "@shared/communicationBoards/talkSupportWords";
import { supportLevelUi } from "@shared/adaptive/supportLevelUi";
import { skipsTapGap } from "./talkTapGap";

const WORDS = talkSupportWords();

const TONE: Record<TalkSupportWord["id"], string> = {
  help: "bg-amber-100 text-amber-950 border-amber-200 hover:bg-amber-200",
  break: "bg-sky-100 text-sky-950 border-sky-200 hover:bg-sky-200",
  stop: "bg-rose-100 text-rose-950 border-rose-200 hover:bg-rose-200",
  no: "bg-slate-100 text-slate-900 border-slate-200 hover:bg-slate-200",
  more_time:
    "bg-violet-100 text-violet-950 border-violet-200 hover:bg-violet-200",
  all_done:
    "bg-emerald-100 text-emerald-950 border-emerald-200 hover:bg-emerald-200",
};

type Props = {
  disabled: boolean;
  /** V1-6: the shared tap gap is running; the words look paused (aria-disabled, dimmed) until it ends. */
  paused?: boolean;
  supportLevel?: number | null;
  onSelect: (word: TalkSupportWord) => void;
  /** Show only these words, in their usual order (the calm break view keeps Help, No and All done). */
  only?: ReadonlyArray<TalkSupportWord["id"]>;
};

/**
 * The six core support words, always on Talk (V1-3). Reports the chosen word only; speaking and
 * logging belong to the tablet, so these taps follow the same rules as board tiles.
 */
export function TalkSupportRow({
  disabled,
  paused,
  supportLevel,
  onSelect,
  only,
}: Props) {
  const adaptiveUi = supportLevelUi(supportLevel);
  const words = only ? WORDS.filter((word) => only.includes(word.id)) : WORDS;
  return (
    <div
      role="group"
      aria-label="Say it fast"
      className="flex flex-wrap gap-2"
      data-adaptive-support-level={adaptiveUi.level}
      data-testid="talk-support-row"
    >
      {words.map((word) => {
        // V1-16: Help and Stop skip the gap, so they never look paused.
        const looksPaused = paused === true && !skipsTapGap(word.id);
        return (
          <button
            key={word.id}
            type="button"
            data-testid={`talk-support-${word.id}`}
            disabled={disabled}
            aria-disabled={looksPaused ? true : undefined}
            onClick={() => onSelect(word)}
            // Fast Support size (72px), above the 64px child minimum.
            style={{
              minHeight: adaptiveUi.supportWordMinSizePx,
              minWidth: adaptiveUi.supportWordMinSizePx,
            }}
            className={`px-4 py-2 rounded-2xl text-lg font-semibold border disabled:opacity-50 ${looksPaused ? "opacity-50" : ""} ${TONE[word.id]}`}
          >
            {word.label}
          </button>
        );
      })}
    </div>
  );
}
