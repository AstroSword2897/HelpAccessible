import { RankBadge } from "./RankBadge";
import type { ComplexityLevel } from "@shared/learn-and-play";
import { LEVEL_TO_RANK } from "@shared/learn-and-play";

interface LevelUpModalProps {
  fromLevel: ComplexityLevel;
  toLevel: ComplexityLevel;
  powerName: string;
  starsBonus: number;
  onCollect: () => void;
}

export function LevelUpModal({
  fromLevel,
  toLevel,
  powerName,
  starsBonus,
  onCollect,
}: LevelUpModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Level up"
    >
      <div className="max-w-md rounded-2xl bg-slate-900 p-6 text-center shadow-xl">
        <p className="text-sm uppercase tracking-wide text-amber-300">Level up</p>
        <div className="mt-4 flex items-center justify-center gap-4">
          <RankBadge level={fromLevel} />
          <span aria-hidden="true">→</span>
          <RankBadge level={toLevel} />
        </div>
        <h2 className="mt-4 text-2xl font-semibold">
          {LEVEL_TO_RANK[fromLevel]} → {LEVEL_TO_RANK[toLevel]}
        </h2>
        <p className="mt-2 text-slate-300">New power: {powerName}</p>
        <p className="mt-2 text-amber-300">+{starsBonus} Stars</p>
        <button
          type="button"
          className="mt-6 rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-950"
          onClick={onCollect}
        >
          Collect
        </button>
      </div>
    </div>
  );
}
