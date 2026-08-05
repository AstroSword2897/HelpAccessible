import { useEffect, useMemo, useState } from "react";
import { useLocation, useParams } from "wouter";
import {
  defaultThemeFromInterests,
  isDomainId,
  isSubdomainId,
  mockSnapshotsForChild,
  nextTargetLevel,
  storageKeyForChild,
  type LevelUpEvent,
} from "@shared/learn-and-play";
import { PlayLayout } from "@/components/learn-and-play/PlayLayout";
import { ThemeEngine } from "@/components/learn-and-play/ThemeEngine";
import { HelpEnergyMeter } from "@/components/learn-and-play/HelpEnergyMeter";
import { TrialCanvas } from "@/components/learn-and-play/TrialCanvas";
import { LevelUpModal } from "@/components/learn-and-play/LevelUpModal";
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

export default function ActivityPlay() {
  const params = useParams<{ domainId: string; subdomainId: string }>();
  const [, setLocation] = useLocation();
  const { activeChildId } = useActiveChild();
  const help = useHelpEnergy();
  const [stars, setStars] = useState(0);
  const [levelUp, setLevelUp] = useState<LevelUpEvent | null>(null);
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

  const theme = useMemo(() => {
    const ia = snapshots
      .filter((s) => s.domainId === "interests_affinities")
      .map((s) => s.independentLevel);
    return defaultThemeFromInterests(ia);
  }, [snapshots]);

  if (!routeOk || !snap || !domainId || !subdomainId || !isDomainId(domainId) || !isSubdomainId(subdomainId)) {
    return (
      <PlayLayout>
        <p className="text-sm text-slate-300">Loading activity…</p>
      </PlayLayout>
    );
  }

  const planned = nextTargetLevel(snap.independentLevel, snap.supportedLevel);

  return (
    <PlayLayout currentStars={stars} nextMilestone={150}>
      <button
        type="button"
        className="text-sm underline"
        onClick={() => setLocation(`/play/domain/${domainId}`)}
      >
        ← Back to path
      </button>
      <h1 className="mt-2 text-xl font-semibold">Activity</h1>
      {error ? <p className="text-rose-300">{error}</p> : null}
      <div className="my-3">
        <HelpEnergyMeter currentLevel={help.currentLevel} />
      </div>
      <ThemeEngine theme={theme}>
        <p className="mb-3 text-sm">Pick the matching card. Theme: {theme}</p>
        <TrialCanvas
          choices={[
            { id: "a", label: "Train", correct: true },
            { id: "b", label: "Cloud", correct: false },
            { id: "c", label: "Chair", correct: false },
          ]}
          onComplete={async (result) => {
            if (busy) return;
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
              if (completed.levelUp) setLevelUp(completed.levelUp);
            } catch (e) {
              setError(e instanceof Error ? e.message : "Trial failed");
            } finally {
              setBusy(false);
            }
          }}
        />
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            className="rounded border px-2 py-1 text-xs"
            onClick={() => {
              help.stepDown();
            }}
          >
            Need a hint
          </button>
        </div>
      </ThemeEngine>
      {levelUp ? (
        <LevelUpModal
          fromLevel={levelUp.fromLevel}
          toLevel={levelUp.toLevel}
          powerName="Tell Others What I Need"
          starsBonus={levelUp.starsToAward}
          onCollect={() => {
            setLevelUp(null);
            setLocation(`/play/domain/${domainId}`);
          }}
        />
      ) : null}
    </PlayLayout>
  );
}
