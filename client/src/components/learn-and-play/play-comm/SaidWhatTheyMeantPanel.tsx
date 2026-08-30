import { useState } from "react";
import {
  SAID_WHAT_THEY_MEANT_VALUES,
  type SaidWhatTheyMeantRating,
  type SaidWhatTheyMeantValue,
} from "@shared/learn-and-play/play-comm";
import {
  appendSaidWhatTheyMeantRating,
  loadSaidWhatTheyMeantRatings,
} from "@/lib/learn-and-play/play-comm/saidWhatTheyMeantStore";

const LABELS: Record<SaidWhatTheyMeantValue, string> = {
  yes: "Yes",
  partly: "Partly",
  not_this_time: "Not this time",
};

export interface SaidWhatTheyMeantPanelProps {
  childId: number;
}

/**
 * Isolated caregiver rating. Never mixed into GR / SDI / LPI or any composite.
 */
export function SaidWhatTheyMeantPanel({ childId }: SaidWhatTheyMeantPanelProps) {
  const [ratings, setRatings] = useState<SaidWhatTheyMeantRating[]>(() =>
    loadSaidWhatTheyMeantRatings(childId),
  );

  return (
    <section
      className="rounded border p-4"
      data-testid="said-what-they-meant"
      data-isolated="true"
    >
      <h2 className="text-lg font-medium">Said What They Meant</h2>
      <p className="mt-1 text-sm text-slate-600">
        A local note for this child only. It is not mixed into growth or independence scores.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {SAID_WHAT_THEY_MEANT_VALUES.map((value) => (
          <button
            key={value}
            type="button"
            className="rounded border px-3 py-1 text-sm"
            onClick={() => {
              appendSaidWhatTheyMeantRating(childId, value);
              setRatings(loadSaidWhatTheyMeantRatings(childId));
            }}
          >
            {LABELS[value]}
          </button>
        ))}
      </div>
      {ratings[0] ? (
        <p className="mt-2 text-sm text-slate-700" data-testid="said-what-they-meant-latest">
          Latest: {LABELS[ratings[0].value]}
        </p>
      ) : null}
    </section>
  );
}
