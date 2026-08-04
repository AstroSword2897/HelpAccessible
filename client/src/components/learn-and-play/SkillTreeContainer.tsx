import {
  COMPLEXITY_LEVELS,
  SUBDOMAINS,
  type ComplexityLevel,
  type DomainId,
  type SubdomainId,
} from "@shared/learn-and-play";
import { AbilityNode } from "./AbilityNode";

export interface SkillTreeSubdomain {
  subdomainId: SubdomainId;
  independentLevel: ComplexityLevel;
  supportedLevel: ComplexityLevel;
  title: string;
}

interface SkillTreeContainerProps {
  domainId: DomainId;
  subdomains: SkillTreeSubdomain[];
  focusedSubdomainId: SubdomainId | null;
  focusedLevel: ComplexityLevel | null;
  onFocus: (id: SubdomainId, level: ComplexityLevel) => void;
  onLaunch: (id: SubdomainId) => void;
}

function nodeState(
  nodeLevel: ComplexityLevel,
  independent: ComplexityLevel,
): "completed" | "current" | "locked" {
  if (nodeLevel < independent) return "completed";
  if (nodeLevel === independent || nodeLevel === ((independent + 1) as ComplexityLevel)) {
    return nodeLevel === independent ? "current" : independent >= 5 ? "completed" : "current";
  }
  if (nodeLevel === ((Math.min(5, independent + 1) as ComplexityLevel))) return "current";
  return "locked";
}

export function SkillTreeContainer({
  domainId,
  subdomains,
  focusedSubdomainId,
  focusedLevel,
  onFocus,
  onLaunch,
}: SkillTreeContainerProps) {
  void domainId;
  return (
    <div className="lap-skill-tree space-y-6">
      {subdomains.map((sub) => (
        <section key={sub.subdomainId} className="rounded-lg border border-slate-700 p-3">
          <h2 className="mb-2 text-sm font-semibold">
            {SUBDOMAINS[sub.subdomainId].label}
          </h2>
          <div className="relative flex flex-col gap-3">
            <svg className="pointer-events-none absolute inset-0 h-full w-8" aria-hidden="true">
              <line x1="16" y1="0" x2="16" y2="100%" stroke="#475569" strokeWidth="2" />
            </svg>
            {COMPLEXITY_LEVELS.map((level) => {
              const state = nodeState(level, sub.independentLevel);
              const selected =
                focusedSubdomainId === sub.subdomainId &&
                (focusedLevel == null
                  ? state === "current"
                  : focusedLevel === level);
              return (
                <AbilityNode
                  key={`${sub.subdomainId}-${level}`}
                  abilityId={`${sub.subdomainId}-L${level}`}
                  level={level}
                  state={state}
                  title={`L${level}`}
                  selected={selected}
                  onSelect={() => onFocus(sub.subdomainId, level)}
                  onLaunch={state === "current" ? () => onLaunch(sub.subdomainId) : undefined}
                />
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
