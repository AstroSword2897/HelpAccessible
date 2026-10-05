import type { ComplexityLevel } from "@shared/learn-and-play";

export interface QuestCardProps {
  title: string;
  plannedLevel: ComplexityLevel;
  expectedStars: number;
  trialsDone: number;
  trialsNeeded: number;
  startDisabled?: boolean;
  mismatchReason?: string;
  onStart: () => void;
}

export function QuestCard({
  title,
  plannedLevel,
  expectedStars,
  trialsDone,
  trialsNeeded,
  startDisabled,
  mismatchReason,
  onStart,
}: QuestCardProps) {
  const progress = Math.min(100, (trialsDone / Math.max(1, trialsNeeded)) * 100);
  return (
    <aside className="mt-4 rounded-xl border border-slate-600 bg-slate-900 p-4">
      <h3 className="text-lg font-semibold text-slate-50">Quest: {title}</h3>
      <p className="text-sm text-slate-300">
        Difficulty: {"★".repeat(plannedLevel)}
        {"☆".repeat(5 - plannedLevel)} (L{plannedLevel})
      </p>
      <div className="mt-2 h-2 overflow-hidden rounded bg-slate-700">
        <div className="h-full bg-amber-400" style={{ width: `${progress}%` }} />
      </div>
      <p className="mt-1 text-xs text-slate-400">
        {trialsDone}/{trialsNeeded} trials toward rank-up · up to {expectedStars} stars
      </p>
      {mismatchReason ? <p className="mt-2 text-sm text-rose-300">{mismatchReason}</p> : null}
      <button
        type="button"
        className="mt-3 rounded bg-emerald-600 px-3 py-2 text-sm text-white disabled:opacity-40"
        disabled={startDisabled}
        onClick={onStart}
      >
        Start quest
      </button>
    </aside>
  );
}
