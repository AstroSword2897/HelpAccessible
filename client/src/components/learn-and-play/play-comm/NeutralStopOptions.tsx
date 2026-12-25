import { NEUTRAL_STOP_OPTIONS, type NeutralStopOption } from "@shared/learn-and-play/play-comm";

const LABELS: Record<NeutralStopOption, string> = {
  stay_quietly: "Stay quietly",
  go_home: "Go home",
  open_support: "Open support",
  // V1-6: it only closes the choices, so it says so.
  close_app: "Keep going",
};

export interface NeutralStopOptionsProps {
  visible: boolean;
  onChoose: (option: NeutralStopOption) => void;
}

/**
 * Neutral Stop choices. Stop itself never auto-navigates here —
 * the learner picks one option explicitly.
 */
export function NeutralStopOptions({ visible, onChoose }: NeutralStopOptionsProps) {
  if (!visible) return null;

  return (
    <div
      className="play-comm-neutral-stop"
      role="dialog"
      aria-modal="true"
      aria-label="What next?"
      data-testid="neutral-stop-options"
    >
      <p className="play-comm-neutral-stop__title">What next?</p>
      <ul className="play-comm-neutral-stop__list">
        {NEUTRAL_STOP_OPTIONS.map((option) => (
          <li key={option}>
            <button
              type="button"
              className="play-comm-neutral-stop__btn"
              data-stop-option={option}
              onClick={() => onChoose(option)}
            >
              {LABELS[option]}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
