import { motion } from "framer-motion";
import { BoardTileGrid } from "@/components/child/BoardTileGrid";
import { BoardPicker } from "@/components/child/BoardPicker";
import { MessageBar } from "@/components/child/MessageBar";
import { PronunciationFeedback } from "@/components/child/PronunciationFeedback";
import { PainScaleComposer } from "@/components/child/PainScaleComposer";
import type { AacBoard, AacHotspot } from "@shared/communicationBoards";
import type { TalkSupportWord } from "@shared/communicationBoards/talkSupportWords";
import {
  supportLevelUi,
  type AdaptiveSupportRuntime,
  type SupportLevelUi,
} from "@shared/adaptive/supportLevelUi";
import { modePanelMotion } from "./modeMotion";
import { TalkSupportRow } from "./TalkSupportRow";
import { isUiRefreshEnabled } from "@/lib/uiRefreshFlag";

// UI refresh (docs/UI_REFRESH.md "Scaling to the window size"). Written out in full so Tailwind generates them.
// Landscape windows at least 1024px wide: controls in a left column that scrolls on its own; tiles and message
// bar fill the right column. Other windows: the original single column.
const REFRESH_PANEL =
  "h-full flex flex-col gap-5 [@media(min-width:1024px)_and_(orientation:landscape)]:grid [@media(min-width:1024px)_and_(orientation:landscape)]:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)] [@media(min-width:1024px)_and_(orientation:landscape)]:grid-rows-[minmax(0,1fr)]";
const REFRESH_CONTROLS =
  "shrink-0 space-y-3 px-0.5 [@media(min-width:1024px)_and_(orientation:landscape)]:min-h-0 [@media(min-width:1024px)_and_(orientation:landscape)]:overflow-y-auto [@media(min-width:1024px)_and_(orientation:landscape)]:pr-2";
const REFRESH_BOARD =
  "flex-1 min-h-0 flex flex-col gap-3 [@media(min-width:1024px)_and_(orientation:landscape)]:h-full";

type Props = {
  reduceMotion: boolean;
  enabledBoardIds: string[];
  activeBoardId: string;
  activeBoard: AacBoard | undefined;
  boardPageIndex: number;
  messageBuffer: string;
  isBusy: boolean;
  /** V1-6: the shared tap gap is running; tiles and support words look paused. */
  tapGapActive?: boolean;
  childId: number | null;
  supportLevel?: number | null;
  adaptiveRuntime?: AdaptiveSupportRuntime | null;
  assistanceUi?: SupportLevelUi;
  pronunciationReview: { displayText: string; g2pTokens: string[] } | null;
  onBoardChange: (boardId: string) => void;
  onPageChange: (index: number) => void;
  onTileTap: (tile: AacHotspot) => void;
  /** V1-3: one of the six core support words, always shown on Talk. */
  onSupportWord: (word: TalkSupportWord) => void;
  onPainCompose: (
    statement: string,
    parts: { location?: string; quality?: string; severity?: string },
    reportsPain: boolean,
  ) => void;
  onClearMessage: () => void;
  /** V1-6: Space in the message bar. */
  onSpaceMessage: () => void;
  onSpeakMessage: () => void;
  onPronunciationDismiss: () => void;
  onPronunciationSaved: () => void;
};

export function TalkModePanel({
  reduceMotion,
  enabledBoardIds,
  activeBoardId,
  activeBoard,
  boardPageIndex,
  messageBuffer,
  isBusy,
  tapGapActive = false,
  childId,
  supportLevel,
  adaptiveRuntime,
  assistanceUi,
  pronunciationReview,
  onBoardChange,
  onPageChange,
  onTileTap,
  onSupportWord,
  onPainCompose,
  onClearMessage,
  onSpaceMessage,
  onSpeakMessage,
  onPronunciationDismiss,
  onPronunciationSaved,
}: Props) {
  const adaptiveUi = assistanceUi ?? supportLevelUi(supportLevel, adaptiveRuntime);
  const refresh = isUiRefreshEnabled();
  return (
    <motion.div
      key="communicate"
      {...modePanelMotion(reduceMotion, "scale")}
      className={refresh ? REFRESH_PANEL : "h-full flex flex-col gap-5"}
      data-talk-layout={refresh ? "responsive" : undefined}
      data-adaptive-assistance={adaptiveUi.adaptation}
      data-adaptive-support-level={adaptiveUi.level}
      data-adaptive-template={adaptiveUi.template}
      data-prompting-level={adaptiveUi.promptingLevel}
    >
      <div className={refresh ? REFRESH_CONTROLS : "shrink-0 space-y-3 px-0.5"} data-talk-controls={refresh ? "" : undefined}>
        {adaptiveUi.showTalkInstruction && adaptiveUi.talkInstruction ? (
          <p className="rounded-2xl bg-sky-50 px-4 py-3 text-center text-lg font-semibold text-sky-950">
            {adaptiveUi.talkInstruction}
          </p>
        ) : null}
        <TalkSupportRow
          disabled={isBusy}
          paused={tapGapActive}
          supportLevel={adaptiveUi.level}
          onSelect={onSupportWord}
        />
        <BoardPicker
          enabledBoardIds={enabledBoardIds}
          activeBoardId={activeBoardId}
          onChange={onBoardChange}
        />
        {activeBoard && activeBoard.pages.length > 1 && (
          <div className="flex gap-2">
            {activeBoard.pages.map((page, index) => (
              <button
                key={page.label ?? index}
                type="button"
                onClick={() => onPageChange(index)}
                className={`px-3.5 py-1.5 rounded-xl text-sm font-semibold border transition-colors ${
                  boardPageIndex === index
                    ? "bg-slate-800 text-white border-slate-800 shadow-sm"
                    : "bg-white border-slate-200 text-slate-700 hover:border-slate-300"
                }`}
              >
                {page.label ?? `Page ${index + 1}`}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className={refresh ? REFRESH_BOARD : "flex-1 min-h-0 flex flex-col gap-3"} data-talk-board={refresh ? "" : undefined}>
        {!activeBoard ? (
          <div className="flex-1 flex items-center justify-center text-muted-foreground">
            Choose a board to start talking.
          </div>
        ) : activeBoard.layout === "pain-composer" ? (
          <PainScaleComposer
            board={activeBoard}
            disabled={isBusy}
            paused={tapGapActive}
            onCompose={onPainCompose}
          />
        ) : (
          // TALK_BOARD_MIN_HEIGHT: the board keeps room for its tiles; when controls and the screen-time banner take
          // the rest, the panel scrolls instead of squeezing the tiles to nothing.
          <div className="flex-1 min-h-48">
            <BoardTileGrid
              board={activeBoard}
              pageIndex={boardPageIndex}
              disabled={isBusy}
              paused={tapGapActive}
              supportLevel={adaptiveUi.level}
              onTileTap={onTileTap}
            />
          </div>
        )}

        {(activeBoard?.layout === "spell" ||
          activeBoard?.pages[boardPageIndex]?.label === "Alphabet") && (
          <MessageBar
            message={messageBuffer}
            disabled={isBusy}
            onClear={onClearMessage}
            onSpace={onSpaceMessage}
            onSpeak={onSpeakMessage}
          />
        )}
        {pronunciationReview && childId != null && (
          <div className="mt-2">
            <PronunciationFeedback
              childId={childId}
              displayText={pronunciationReview.displayText}
              g2pTokens={pronunciationReview.g2pTokens}
              onDismiss={onPronunciationDismiss}
              onSaved={onPronunciationSaved}
            />
          </div>
        )}
      </div>
    </motion.div>
  );
}
