import { useMemo } from "react";
import {
  DOMAIN_IDS,
  DOMAINS,
  learnerFacingRankLevel,
  projectGameState,
  rankLabelForLevel,
  storageKeyForChild,
  type ComplexityLevel,
  type DomainId,
} from "@shared/learn-and-play";
import type { AssessmentDomainScores } from "@shared/schema";
import { GalaxyMap, type GalaxyDomainView } from "@/components/learn-and-play/GalaxyMap";
import { StarJarWidget } from "@/components/learn-and-play/StarJarWidget";
import { useLapStarBalance } from "@/hooks/learn-and-play/useLapStarBalance";
import "@/components/learn-and-play/learn-and-play.css";

/** Map skill-assessment domains onto Learn & Play galaxy domains. */
const ASSESSMENT_KEY_BY_DOMAIN: Partial<
  Record<DomainId, keyof AssessmentDomainScores>
> = {
  communication: "communication",
  social: "social",
  daily_living: "adaptive",
  self_regulation: "adaptive",
  play_leisure: "play",
  motor: "physical",
  learning: "advanced",
};

function clampComplexity(n: number | undefined | null, fallback: ComplexityLevel): ComplexityLevel {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return fallback;
  return Math.min(5, Math.max(1, v)) as ComplexityLevel;
}

function readHighWater(childId: number, domainId: DomainId): ComplexityLevel | null {
  try {
    const raw = localStorage.getItem(storageKeyForChild(childId, `highWater:${domainId}`));
    const n = Number(raw);
    if (n >= 1 && n <= 5) return n as ComplexityLevel;
  } catch {
    /* ignore */
  }
  return null;
}

export function readPlayStars(childId: number): number {
  try {
    const raw = localStorage.getItem(storageKeyForChild(childId, "stars"));
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function buildGalaxyDomains(input: {
  childId: number;
  domainScores?: AssessmentDomainScores | null;
  profileComplexity?: number | null;
}): GalaxyDomainView[] {
  const fallback = clampComplexity(input.profileComplexity, 1);

  return DOMAIN_IDS.map((domainId) => {
    const assessmentKey = ASSESSMENT_KEY_BY_DOMAIN[domainId];
    const fromAssessment =
      assessmentKey && input.domainScores
        ? clampComplexity(
            input.domainScores[assessmentKey] as number | undefined,
            fallback,
          )
        : fallback;
    const highWater = input.childId ? readHighWater(input.childId, domainId) : null;
    const facing = learnerFacingRankLevel(fromAssessment, highWater ?? fromAssessment);
    const projection = projectGameState({
      domainId,
      independentLevel: facing,
      supportedLevel: facing,
      currentPromptLevel: "INDEPENDENT",
    });
    const status = facing >= 5 ? "mastered" : facing >= 3 ? "active" : "growing";
    return {
      domainId,
      rankLevel: facing,
      rankLabel: projection.rank,
      status: status as GalaxyDomainView["status"],
    };
  });
}

interface PlayGalaxyViewProps {
  childId: number;
  domainScores?: AssessmentDomainScores | null;
  profileComplexity?: number | null;
  onSelectDomain: (domainId: DomainId) => void;
  /** Compact tablet embed vs full learner page. */
  variant?: "page" | "tablet";
  showStarJar?: boolean;
  nextMilestone?: number;
  /** Caregiver's allowed activity types: undefined/null = all, [] = none (AU-PLAY-02). */
  allowedDomainIds?: readonly string[] | null;
}

export function PlayGalaxyView({
  childId,
  domainScores = null,
  profileComplexity = null,
  onSelectDomain,
  variant = "page",
  showStarJar = false,
  nextMilestone = 150,
  allowedDomainIds,
}: PlayGalaxyViewProps) {
  const domains = useMemo(
    () => buildGalaxyDomains({ childId, domainScores, profileComplexity }),
    [childId, domainScores, profileComplexity],
  );
  const localStars = readPlayStars(childId);
  const stars = useLapStarBalance(childId, localStars);
  const isTablet = variant === "tablet";
  const source = domainScores ? "assessment" : "profile";

  return (
    <div
      className={
        isTablet
          ? "lap-play-galaxy lap-play-galaxy--tablet relative h-full w-full overflow-auto rounded-3xl bg-slate-950 p-4 text-slate-50"
          : "lap-play-galaxy"
      }
      data-lap-child-id={childId}
      data-lap-rank-source={source}
    >
      {showStarJar ? (
        <div className="absolute right-3 top-3 z-20">
          <StarJarWidget currentStars={stars} nextMilestone={nextMilestone} />
        </div>
      ) : null}
      <h1 className={`mb-2 font-semibold ${isTablet ? "pr-16 text-3xl" : "text-2xl"}`}>Playtime</h1>
      <p className={`mb-4 ${isTablet ? "text-base text-slate-300" : "text-sm text-slate-300"}`}>
        Eight skill galaxies. Your badge shows the highest rank you have earned.
      </p>
      <GalaxyMap domains={domains} onSelect={onSelectDomain} allowedDomainIds={allowedDomainIds} />
      <ul className={`mt-4 ${isTablet ? "text-sm text-slate-400" : "text-xs text-slate-400"}`}>
        {DOMAIN_IDS.filter((id) => allowedDomainIds == null || allowedDomainIds.includes(id)).map((id) => (
          <li key={id}>
            {DOMAINS[id].label}:{" "}
            {rankLabelForLevel(domains.find((d) => d.domainId === id)?.rankLevel ?? 1)}
          </li>
        ))}
      </ul>
    </div>
  );
}
