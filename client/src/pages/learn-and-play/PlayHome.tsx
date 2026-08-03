import { useMemo } from "react";
import { useLocation } from "wouter";
import {
  DOMAIN_IDS,
  DOMAINS,
  learnerFacingRankLevel,
  mockSnapshotsForChild,
  projectGameState,
  rankLabelForLevel,
  rollupDomainIndependentLevel,
  storageKeyForChild,
  type ComplexityLevel,
  type DomainId,
} from "@shared/learn-and-play";
import { PlayLayout } from "@/components/learn-and-play/PlayLayout";
import { GalaxyMap, type GalaxyDomainView } from "@/components/learn-and-play/GalaxyMap";
import { useActiveChild } from "@/hooks/use-active-child";
import "@/components/learn-and-play/learn-and-play.css";

function readHighWater(childId: number, domainId: DomainId): ComplexityLevel {
  try {
    const raw = localStorage.getItem(storageKeyForChild(childId, `highWater:${domainId}`));
    const n = Number(raw);
    if (n >= 1 && n <= 5) return n as ComplexityLevel;
  } catch {
    /* ignore */
  }
  return 1;
}

function readStars(childId: number): number {
  try {
    const raw = localStorage.getItem(storageKeyForChild(childId, "stars"));
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

export default function PlayHome() {
  const { activeChildId } = useActiveChild();
  const [, setLocation] = useLocation();
  const childId = activeChildId ?? 0;

  const domains: GalaxyDomainView[] = useMemo(() => {
    const snaps = mockSnapshotsForChild(childId);
    return DOMAIN_IDS.map((domainId) => {
      const levels = snaps
        .filter((s) => s.domainId === domainId)
        .map((s) => s.independentLevel);
      const independent =
        levels.length > 0 ? rollupDomainIndependentLevel(levels) : (1 as ComplexityLevel);
      const highWater = childId ? readHighWater(childId, domainId) : independent;
      const facing = learnerFacingRankLevel(independent, highWater);
      const projection = projectGameState({
        domainId,
        independentLevel: facing,
        supportedLevel: facing,
        currentPromptLevel: "INDEPENDENT",
      });
      const status =
        facing >= 5 ? "mastered" : facing >= 3 ? "active" : "growing";
      return {
        domainId,
        rankLevel: facing,
        rankLabel: projection.rank,
        status: status as GalaxyDomainView["status"],
      };
    });
  }, [childId]);

  if (!activeChildId) {
    setLocation("/welcome");
    return null;
  }

  return (
    <PlayLayout currentStars={readStars(activeChildId)} nextMilestone={150}>
      <h1 className="mb-2 text-2xl font-semibold">My World</h1>
      <p className="mb-4 text-sm text-slate-300">
        Eight skill galaxies. Your badge shows the highest rank you have earned.
      </p>
      <GalaxyMap
        domains={domains}
        onSelect={(domainId) => setLocation(`/play/domain/${domainId}`)}
      />
      <ul className="mt-4 text-xs text-slate-400">
        {DOMAIN_IDS.map((id) => (
          <li key={id}>
            {DOMAINS[id].label}: {rankLabelForLevel(domains.find((d) => d.domainId === id)?.rankLevel ?? 1)}
          </li>
        ))}
      </ul>
    </PlayLayout>
  );
}
