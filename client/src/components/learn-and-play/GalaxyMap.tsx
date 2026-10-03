import { useMemo, useRef, useState } from "react";
import {
  DOMAINS,
  DOMAIN_IDS,
  type ComplexityLevel,
  type DomainId,
  type RankLabel,
} from "@shared/learn-and-play";
import { DomainNode, type DomainNodeStatus } from "./DomainNode";

export interface GalaxyDomainView {
  domainId: DomainId;
  rankLevel: ComplexityLevel;
  rankLabel: RankLabel;
  status: DomainNodeStatus;
}

interface GalaxyMapProps {
  domains: GalaxyDomainView[];
  onSelect: (domainId: DomainId) => void;
  /** Caregiver's allowed activity types: undefined/null = all, [] = none (AU-PLAY-02). */
  allowedDomainIds?: readonly string[] | null;
}

const MAP_SIZE = 500;
const ORBIT_RADIUS = 160;
const MAP_CENTER = MAP_SIZE / 2;
const MIN_SCALE = 0.6;
const MAX_SCALE = 2;
/** Ignore jitter so taps on empty space don't steal clicks; real pans still feel immediate. */
const PAN_THRESHOLD_PX = 6;

type DragState = {
  pointerId: number;
  pointerX: number;
  pointerY: number;
  panX: number;
  panY: number;
  unitX: number;
  unitY: number;
  active: boolean;
};

export const DEFAULT_DOMAIN_VIEW = {
  rankLevel: 1 as ComplexityLevel,
  rankLabel: "Explorer" as RankLabel,
  status: "growing" as DomainNodeStatus,
};

function isDomainNodeTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest(".lap-domain-node"));
}

export function GalaxyMap({ domains, onSelect, allowedDomainIds }: GalaxyMapProps) {
  const [scale, setScale] = useState(1);
  /** Pan in viewBox units (same space as node coordinates). */
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<DragState | null>(null);

  const byId = useMemo(() => new Map(domains.map((d) => [d.domainId, d])), [domains]);

  const visibleDomainIds = DOMAIN_IDS.filter((id) => allowedDomainIds == null || allowedDomainIds.includes(id));
  const nodes = visibleDomainIds.map((domainId, index) => {
    const angle = (index / visibleDomainIds.length) * Math.PI * 2 - Math.PI / 2;
    const view = byId.get(domainId);
    return {
      domainId,
      label: DOMAINS[domainId].label,
      rankLevel: view?.rankLevel ?? DEFAULT_DOMAIN_VIEW.rankLevel,
      rankLabel: view?.rankLabel ?? DEFAULT_DOMAIN_VIEW.rankLabel,
      status: view?.status ?? DEFAULT_DOMAIN_VIEW.status,
      cx: MAP_CENTER + Math.cos(angle) * ORBIT_RADIUS,
      cy: MAP_CENTER + Math.sin(angle) * ORBIT_RADIUS,
    };
  });

  return (
    <div className="lap-galaxy-map">
      <div className="lap-galaxy-map__controls">
        <button
          type="button"
          onClick={() => setScale((s) => Math.min(MAX_SCALE, s + 0.1))}
          aria-label="Zoom in"
        >
          +
        </button>
        <button
          type="button"
          onClick={() => setScale((s) => Math.max(MIN_SCALE, s - 0.1))}
          aria-label="Zoom out"
        >
          −
        </button>
      </div>
      <svg
        viewBox={`0 0 ${MAP_SIZE} ${MAP_SIZE}`}
        className="lap-galaxy-map__svg"
        role="group"
        aria-label="Playtime skill galaxies"
        onPointerDown={(e) => {
          // Domain nodes own the gesture so clicks navigate instead of panning.
          if (isDomainNodeTarget(e.target)) return;
          const svg = e.currentTarget;
          const rect = svg.getBoundingClientRect();
          const unitX = MAP_SIZE / Math.max(1, rect.width);
          const unitY = MAP_SIZE / Math.max(1, rect.height);
          drag.current = {
            pointerId: e.pointerId,
            pointerX: e.clientX * unitX,
            pointerY: e.clientY * unitY,
            panX: pan.x,
            panY: pan.y,
            unitX,
            unitY,
            active: false,
          };
          svg.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const state = drag.current;
          if (!state || state.pointerId !== e.pointerId) return;
          const dxPx = (e.clientX * state.unitX - state.pointerX) / state.unitX;
          const dyPx = (e.clientY * state.unitY - state.pointerY) / state.unitY;
          if (!state.active) {
            if (Math.hypot(dxPx, dyPx) < PAN_THRESHOLD_PX) return;
            state.active = true;
          }
          setPan({
            x: state.panX + (e.clientX * state.unitX - state.pointerX),
            y: state.panY + (e.clientY * state.unitY - state.pointerY),
          });
        }}
        onPointerUp={(e) => {
          if (drag.current?.pointerId === e.pointerId) drag.current = null;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
        onPointerCancel={(e) => {
          if (drag.current?.pointerId === e.pointerId) drag.current = null;
        }}
      >
        <defs>
          <radialGradient id="lap-space" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#1e3a5f" />
            <stop offset="100%" stopColor="#0b1220" />
          </radialGradient>
        </defs>
        <rect width={MAP_SIZE} height={MAP_SIZE} fill="url(#lap-space)" />
        <g transform={`translate(${pan.x}, ${pan.y}) scale(${scale})`}>
          {nodes.map((node) => (
            <DomainNode key={node.domainId} {...node} onSelect={onSelect} />
          ))}
        </g>
      </svg>
    </div>
  );
}
