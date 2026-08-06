import { useEffect, useMemo, useState } from "react";
import { useLocation, useParams } from "wouter";
import {
  buildQuestMetadata,
  defaultThemeFromInterests,
  isDomainId,
  isSubdomainId,
  mockSnapshotsForChild,
  nextTargetLevel,
  resolveActivityDefinition,
  storageKeyForChild,
  type GrowthEvent,
  type LapThemeId,
} from "@shared/learn-and-play";
import { PlayLayout } from "@/components/learn-and-play/PlayLayout";
import { ThemeEngine } from "@/components/learn-and-play/ThemeEngine";
import { QuestController } from "@/components/learn-and-play/QuestController";
import { useHelpEnergy } from "@/hooks/learn-and-play/useHelpEnergy";
import { completeActivityTrial } from "@/services/learn-and-play/completeActivityTrial";
import { useActiveChild } from "@/hooks/use-active-child";
import "@/components/learn-and-play/learn-and-play.css";

function readStars(childId: number): number {
  try {
    return Number(localStorage.getItem(storageKeyForChild(childId, "stars"))) || 0;
  } catch {
    return 0;
  }
}

/**
 * Route shell: load CCF context → quest + activity definition → QuestController.
 * Does not hardcode trial choices or quest copy.
 */
export default function ActivityPlay() {
  const params = useParams<{ domainId: string; subdomainId: string }>();
  const [, setLocation] = useLocation();
  const { activeChildId } = useActiveChild();
  const help = useHelpEnergy();
  const [stars, setStars] = useState(0);
  const [lastGrowth, setLastGrowth] = useState<GrowthEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const domainId = params.domainId;
  const subdomainId = params.subdomainId;
  const routeOk =
    !!activeChildId &&
    !!domainId &&
    isDomainId(domainId) &&
    !!subdomainId &&
    isSubdomainId(subdomainId);

  useEffect(() => {
    if (!activeChildId) {
      setLocation("/welcome");
      return;
    }
    if (!domainId || !isDomainId(domainId) || !subdomainId || !isSubdomainId(subdomainId)) {
      setLocation("/play");
      return;
    }
    setStars(readStars(activeChildId));
  }, [activeChildId, domainId, subdomainId, setLocation]);

  const snapshots = useMemo(
    () => (activeChildId ? mockSnapshotsForChild(activeChildId) : []),
    [activeChildId],
  );

  const snap = useMemo(() => {
    if (!subdomainId || !isSubdomainId(subdomainId)) return null;
    return snapshots.find((s) => s.subdomainId === subdomainId) ?? null;
  }, [snapshots, subdomainId]);

  const theme = useMemo((): LapThemeId => {
    const ia = snapshots
      .filter((s) => s.domainId === "interests_affinities")
      .map((s) => s.independentLevel);
    return defaultThemeFromInterests(ia);
  }, [snapshots]);

  const planned = snap ? nextTargetLevel(snap.independentLevel, snap.supportedLevel) : null;

  const quest = useMemo(() => {
    if (!routeOk || !planned || !domainId || !subdomainId) return null;
    if (!isDomainId(domainId) || !isSubdomainId(subdomainId)) return null;
    return buildQuestMetadata({
      domainId,
      subdomainId,
      plannedLevel: planned,
      helpLevel: help.currentLevel,
      themeId: theme,
    });
  }, [routeOk, planned, domainId, subdomainId, help.currentLevel, theme]);

  const activity = useMemo(() => {
    if (!routeOk || !planned || !domainId || !subdomainId) return null;
    if (!isDomainId(domainId) || !isSubdomainId(subdomainId)) return null;
    return resolveActivityDefinition({
      domainId,
      subdomainId,
      level: planned,
      themeId: theme,
    });
  }, [routeOk, planned, domainId, subdomainId, theme]);

  if (!routeOk || !snap || !quest || !activity || !planned || !domainId || !subdomainId) {
    return (
      <PlayLayout>
        <p className="text-sm text-slate-300">Loading quest…</p>
      </PlayLayout>
    );
  }

  return (
    <PlayLayout currentStars={stars} nextMilestone={150}>
      <button
        type="button"
        className="text-sm underline"
        onClick={() => setLocation(`/play/domain/${domainId}`)}
      >
        ← Back to path
      </button>
      <ThemeEngine theme={theme}>
        <QuestController
          quest={quest}
          activity={activity}
          helpLevel={help.currentLevel}
          busy={busy}
          error={error}
          lastGrowth={lastGrowth}
          onNeedHint={() => help.stepDown()}
          onDismissReward={() => {
            setLastGrowth(null);
            setLocation(`/play/domain/${domainId}`);
          }}
          onCollectLevelUp={() => {
            setLastGrowth(null);
            setLocation(`/play/domain/${domainId}`);
          }}
          onTrialComplete={async (result) => {
            if (busy || lastGrowth) return;
            setBusy(true);
            setError(null);
            try {
              const completed = await completeActivityTrial({
                childId: activeChildId!,
                domainId,
                subdomainId,
                plannedLevel: planned,
                independentLevel: snap.independentLevel,
                helpLevel: help.currentLevel,
                promptStepCount: help.promptStepCount,
                themeId: theme,
                choice: result,
              });
              if (completed.steppedDown) help.stepDown();
              setStars(completed.starsTotal);
              setLastGrowth(completed);
            } catch (e) {
              setError(e instanceof Error ? e.message : "Trial failed");
            } finally {
              setBusy(false);
            }
          }}
        />
      </ThemeEngine>
    </PlayLayout>
  );
}
