import type { ComplexityLevel, RankLabel } from "@shared/learn-and-play";
import type { DomainId } from "@shared/learn-and-play";

export type DomainNodeStatus = "growing" | "active" | "mastered";

export interface DomainNodeProps {
  domainId: DomainId;
  label: string;
  rankLevel: ComplexityLevel;
  rankLabel: RankLabel;
  status: DomainNodeStatus;
  onSelect: (domainId: DomainId) => void;
  cx: number;
  cy: number;
}

const STATUS_CLASS: Record<DomainNodeStatus, string> = {
  growing: "lap-domain-node--growing",
  active: "lap-domain-node--active",
  mastered: "lap-domain-node--mastered",
};

export function DomainNode({
  domainId,
  label,
  rankLevel,
  rankLabel,
  status,
  onSelect,
  cx,
  cy,
}: DomainNodeProps) {
  return (
    <g
      className={`lap-domain-node ${STATUS_CLASS[status]}`}
      transform={`translate(${cx}, ${cy})`}
      role="button"
      tabIndex={0}
      aria-label={`${label}, ${rankLabel}, ${status}`}
      onPointerDown={(e) => {
        // Keep map pan from capturing this gesture.
        e.stopPropagation();
      }}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(domainId);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(domainId);
        }
      }}
    >
      {/* Invisible hit pad — glow/filter is not part of the painted hit target. */}
      <circle r={48} className="lap-domain-node__hit" />
      <circle r={36} className="lap-domain-node__orb" />
      <text textAnchor="middle" dy="-4" className="lap-domain-node__label">
        {label}
      </text>
      <text textAnchor="middle" dy="14" className="lap-domain-node__rank">
        L{rankLevel} {rankLabel}
      </text>
      {status === "mastered" ? (
        <text textAnchor="middle" dy="28" aria-hidden="true">
          ✓
        </text>
      ) : null}
      {status === "active" ? (
        <text textAnchor="middle" dy="28" aria-hidden="true">
          ●
        </text>
      ) : null}
    </g>
  );
}
