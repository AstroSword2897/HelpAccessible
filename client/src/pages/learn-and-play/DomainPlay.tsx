import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import {
  DOMAINS,
  isDomainId,
  isMismatch,
  nextTargetLevel,
  projectGameState,
  rubricCell,
  storageKeyForChild,
  subdomainsForDomain,
  type ComplexityLevel,
  type DomainId,
  type SubdomainId,
} from "@shared/learn-and-play";
import { PlayLayout } from "@/components/learn-and-play/PlayLayout";
import { SkillTreeContainer } from "@/components/learn-and-play/SkillTreeContainer";
import { QuestCard } from "@/components/learn-and-play/QuestCard";
import { useActiveChild } from "@/hooks/use-active-child";
import "@/components/learn-and-play/learn-and-play.css";

function readStars(childId: number): number {
  try {
    return Number(localStorage.getItem(storageKeyForChild(childId, "stars"))) || 0;
  } catch {
    return 0;
  }
}

export default function DomainPlay() {
  const params = useParams<{ domainId: string }>();
  const [, setLocation] = useLocation();
  const { activeChildId } = useActiveChild();
  const domainId = params.domainId;

  useEffect(() => {
    if (!activeChildId) setLocation("/welcome");
    else if (!domainId || !isDomainId(domainId)) setLocation("/play");
  }, [activeChildId, domainId, setLocation]);

  const snaps: Array<{
    subdomainId: SubdomainId;
    independentLevel: ComplexityLevel;
    supportedLevel: ComplexityLevel;
  }> = [];

  const subdomainViews = useMemo(() => {
    if (!domainId || !isDomainId(domainId)) return [];
    return subdomainsForDomain(domainId).map((subdomainId) => {
      const snap = snaps.find((s) => s.subdomainId === subdomainId);
      const independent = snap?.independentLevel ?? (1 as ComplexityLevel);
      const supported = snap?.supportedLevel ?? independent;
      return {
        subdomainId,
        independentLevel: independent,
        supportedLevel: supported,
        title: subdomainId,
      };
    });
  }, [domainId, snaps]);

  const [focusId, setFocusId] = useState<SubdomainId | null>(null);
  const [focusLevel, setFocusLevel] = useState<ComplexityLevel | null>(null);
  const focused = subdomainViews.find((s) => s.subdomainId === focusId) ?? subdomainViews[0];
  const safeTarget = focused
    ? nextTargetLevel(focused.independentLevel, focused.supportedLevel)
    : (1 as ComplexityLevel);
  /** Selected ability level, or the safe next growth target when none chosen yet. */
  const planned = focusLevel ?? safeTarget;
  const mismatch = focused ? isMismatch(planned, focused.independentLevel) : false;
  const projection = focused
    ? projectGameState({
        domainId: domainId as DomainId,
        subdomainId: focused.subdomainId,
        independentLevel: focused.independentLevel,
        supportedLevel: focused.supportedLevel,
        currentPromptLevel: "INDEPENDENT",
      })
    : null;

  if (!activeChildId || !domainId || !isDomainId(domainId)) return null;

  return (
    <PlayLayout currentStars={readStars(activeChildId)} nextMilestone={150}>
      <Link href="/child?mode=games" className="text-sm underline">
        ← Playtime
      </Link>
      <h1 className="mt-2 text-2xl font-semibold">{DOMAINS[domainId].label}</h1>
      <p className="mb-4 text-sm text-slate-300">Level-Up Path — rubric criteria make each level observable.</p>
      <SkillTreeContainer
        domainId={domainId}
        subdomains={subdomainViews}
        focusedSubdomainId={focused?.subdomainId ?? null}
        focusedLevel={focusLevel}
        onFocus={(id, level) => {
          setFocusId(id);
          setFocusLevel(level);
        }}
        onLaunch={(id) => setLocation(`/play/domain/${domainId}/activity/${id}`)}
      />
      {focused && projection ? (
        <QuestCard
          title={focused.subdomainId}
          plannedLevel={planned}
          expectedStars={projection.starsEligible}
          trialsDone={0}
          trialsNeeded={3}
          startDisabled={mismatch}
          mismatchReason={
            mismatch
              ? `Planned L${planned} is above independent L${focused.independentLevel}+1 (${rubricCell("C4", planned).fail})`
              : undefined
          }
          onStart={() => setLocation(`/play/domain/${domainId}/activity/${focused.subdomainId}`)}
        />
      ) : null}
    </PlayLayout>
  );
}
