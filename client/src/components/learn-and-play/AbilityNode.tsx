import { rubricCell, type ComplexityLevel } from "@shared/learn-and-play";

export interface AbilityNodeProps {
  abilityId: string;
  level: ComplexityLevel;
  state: "completed" | "current" | "locked";
  title: string;
  selected?: boolean;
  onSelect?: () => void;
  onLaunch?: () => void;
}

export function AbilityNode({
  abilityId,
  level,
  state,
  title,
  selected,
  onSelect,
  onLaunch,
}: AbilityNodeProps) {
  const criteria = rubricCell("C4", level);
  return (
    <div
      className={`lap-ability-node lap-ability-node--${state} ml-8 rounded-md bg-slate-900 p-3 ${selected ? "ring-2 ring-sky-400" : ""}`}
      data-ability-id={abilityId}
    >
      <button type="button" className="w-full text-left" onClick={onSelect}>
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium">
            {title} {state === "completed" ? "✓" : state === "locked" ? "🔒" : ""}
          </span>
          {state === "current" && onLaunch ? (
            <span
              role="link"
              tabIndex={0}
              className="rounded bg-sky-600 px-2 py-1 text-xs"
              onClick={(e) => {
                e.stopPropagation();
                onLaunch();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") onLaunch();
              }}
            >
              Start
            </span>
          ) : null}
        </div>
        <p className="mt-1 text-xs text-slate-400">{criteria.pass}</p>
        {state === "locked" ? (
          <p className="mt-1 text-xs text-amber-300">Requires prior level independence.</p>
        ) : null}
      </button>
    </div>
  );
}
