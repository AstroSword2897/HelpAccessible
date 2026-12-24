import type { TalkSupportWord } from "@shared/communicationBoards/talkSupportWords";
import { TalkSupportRow } from "./TalkSupportRow";

type Props = {
  paused: boolean;
  onSupportWord: (word: TalkSupportWord) => void;
  onReady: () => void;
};

/**
 * V1-6 §3.2: "Stay quietly". A silent, still screen over the board: no sound or movement of its own. The child can
 * still say Help, No or All done (Talk is never blocked, V1-3), and "I'm ready" closes it. It records nothing new;
 * Stop has already recorded stop_requested.
 */
export function QuietTimeScreen({ paused, onSupportWord, onReady }: Props) {
  return (
    <div
      className="play-comm-shell__support-takeover flex flex-col items-center justify-center gap-6 text-center"
      role="dialog"
      aria-modal="true"
      aria-label="Quiet time"
      data-testid="quiet-time-screen"
    >
      <p className="play-comm-neutral-stop__title">Quiet time.</p>
      <TalkSupportRow disabled={false} paused={paused} only={["help", "no", "all_done"]} onSelect={onSupportWord} />
      <button type="button" className="play-comm-neutral-stop__btn" data-testid="quiet-time-ready" onClick={onReady}>
        I'm ready
      </button>
    </div>
  );
}
