import { motion } from "framer-motion";
import { BoardTileGrid } from "@/components/child/BoardTileGrid";
import { BoardPicker } from "@/components/child/BoardPicker";
import { MessageBar } from "@/components/child/MessageBar";
import { PronunciationFeedback } from "@/components/child/PronunciationFeedback";
import { PainScaleComposer } from "@/components/child/PainScaleComposer";
import type { AacBoard, AacHotspot } from "@shared/communicationBoards";
import { ASL_COMMON_SIGNS, ASL_DICTIONARY_BASE } from "./constants";
import { modePanelMotion } from "./modeMotion";

type Props = {
  reduceMotion: boolean;
  enabledBoardIds: string[];
  activeBoardId: string;
  activeBoard: AacBoard | undefined;
  boardPageIndex: number;
  messageBuffer: string;
  isBusy: boolean;
  allowedOpenAsl: boolean;
  childId: number | null;
  pronunciationReview: { displayText: string; g2pTokens: string[] } | null;
  onBoardChange: (boardId: string) => void;
  onPageChange: (index: number) => void;
  onTileTap: (tile: AacHotspot) => void;
  onPainCompose: (
    statement: string,
    parts: { location?: string; quality?: string; severity?: string },
  ) => void;
  onClearMessage: () => void;
  onSpeakMessage: () => void;
  onAslOpened: (label: string, signPath: string) => void;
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
  allowedOpenAsl,
  childId,
  pronunciationReview,
  onBoardChange,
  onPageChange,
  onTileTap,
  onPainCompose,
  onClearMessage,
  onSpeakMessage,
  onAslOpened,
  onPronunciationDismiss,
  onPronunciationSaved,
}: Props) {
  return (
    <motion.div
      key="communicate"
      {...modePanelMotion(reduceMotion, "scale")}
      className="h-full flex flex-col gap-5"
    >
      <div className="shrink-0 space-y-3 px-0.5">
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

      <div className="flex-1 min-h-0 flex flex-col gap-3">
        {!activeBoard ? (
          <div className="flex-1 flex items-center justify-center text-muted-foreground">
            Choose a board to start talking.
          </div>
        ) : activeBoard.layout === "pain-composer" ? (
          <PainScaleComposer
            board={activeBoard}
            disabled={isBusy}
            onCompose={(statement, parts) => onPainCompose(statement, parts)}
          />
        ) : (
          <div className="flex-1 min-h-0">
            <BoardTileGrid
              board={activeBoard}
              pageIndex={boardPageIndex}
              disabled={isBusy}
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
      <div className="mt-2 w-full max-w-4xl mx-auto px-1 shrink-0">
        <details className="rounded-2xl border border-border bg-white/90 px-4 py-2.5 shadow-[var(--shadow-premium)]">
          <summary className="cursor-pointer text-sm font-semibold text-foreground">
            American Sign Language (ASL)
          </summary>
          <div className="mt-2 flex flex-wrap justify-center gap-2 pb-1">
            {allowedOpenAsl &&
              ASL_COMMON_SIGNS.slice(0, 12).map(({ label, signPath }) => (
                <a
                  key={signPath}
                  href={`${ASL_DICTIONARY_BASE}/${signPath}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => onAslOpened(label, signPath)}
                  className="px-2.5 py-1.5 rounded-xl bg-muted/50 border border-border text-muted-foreground text-xs font-medium hover:bg-sky-50 hover:text-foreground hover:border-primary/25"
                >
                  {label}
                </a>
              ))}
          </div>
        </details>
      </div>
    </motion.div>
  );
}
