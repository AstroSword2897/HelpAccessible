import { useMemo, useState } from "react";
import type { ActivityOption } from "@shared/learn-and-play";

interface TrialCanvasProps {
  choices: ActivityOption[];
  disabled?: boolean;
  onComplete: (result: {
    selectedOptionId: string;
    correct: boolean;
    firstResponseLatencyMs: number;
  }) => void;
}

/**
 * Renders an ActivityDefinition choice interaction — does not invent options.
 */
export function TrialCanvas({ choices, disabled = false, onComplete }: TrialCanvasProps) {
  const startedAt = useMemo(() => Date.now(), []);
  const [locked, setLocked] = useState(false);
  const inactive = locked || disabled;

  return (
    <div className="grid gap-3 sm:grid-cols-3" role="group" aria-label="Choose an answer">
      {choices.map((choice) => (
        <button
          key={choice.id}
          type="button"
          disabled={inactive}
          className="lap-trial-choice rounded-xl border border-slate-500 bg-slate-800 p-4 text-lg hover:bg-slate-700 disabled:opacity-50"
          aria-label={choice.audio ?? choice.label}
          onClick={() => {
            if (inactive) return;
            setLocked(true);
            onComplete({
              selectedOptionId: choice.id,
              correct: choice.correct,
              firstResponseLatencyMs: Date.now() - startedAt,
            });
          }}
        >
          {choice.image ? (
            <img
              src={choice.image}
              alt=""
              className="lap-trial-choice__image mb-2 mx-auto h-16 w-16 object-contain"
            />
          ) : null}
          {choice.label}
        </button>
      ))}
    </div>
  );
}
