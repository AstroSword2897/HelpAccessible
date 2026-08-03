import { useMemo, useState } from "react";

export interface TrialChoice {
  id: string;
  label: string;
  correct: boolean;
}

interface TrialCanvasProps {
  choices: TrialChoice[];
  onComplete: (result: {
    selectedOptionId: string;
    correct: boolean;
    firstResponseLatencyMs: number;
  }) => void;
}

export function TrialCanvas({ choices, onComplete }: TrialCanvasProps) {
  const startedAt = useMemo(() => Date.now(), []);
  const [locked, setLocked] = useState(false);

  return (
    <div className="grid gap-3 sm:grid-cols-3" role="group" aria-label="Choose an answer">
      {choices.map((choice) => (
        <button
          key={choice.id}
          type="button"
          disabled={locked}
          className="rounded-xl border border-slate-500 bg-slate-800 p-4 text-lg hover:bg-slate-700 disabled:opacity-50"
          onClick={() => {
            if (locked) return;
            setLocked(true);
            onComplete({
              selectedOptionId: choice.id,
              correct: choice.correct,
              firstResponseLatencyMs: Date.now() - startedAt,
            });
          }}
        >
          {choice.label}
        </button>
      ))}
    </div>
  );
}
