import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useParams } from "wouter";
import {
  buildQuestMetadata,
  FALLBACK_THEME_ID,
  isDomainId,
  isSubdomainId,
  nextTargetLevel,
  resolveActivityDefinition,
  storageKeyForChild,
  themeLabel,
  type GrowthEvent,
  type LapThemeId,
  type ComplexityLevel,
} from "@shared/learn-and-play";
import { PlayLayout } from "@/components/learn-and-play/PlayLayout";
import { StorybookFrame } from "@/components/learn-and-play/StorybookFrame";
import { QuestController } from "@/components/learn-and-play/QuestController";
import { useHelpEnergy } from "@/hooks/learn-and-play/useHelpEnergy";
import { completeActivityTrial } from "@/services/learn-and-play/completeActivityTrial";
import { useActiveChild } from "@/hooks/use-active-child";
import {
  fallbackThemeResolution,
  useResolvedLapTheme,
  type ThemeResolutionPayload,
} from "@/hooks/learn-and-play/useResolvedLapTheme";
import {
  newRumSessionId,
  reportTrialResultTransition,
  schedulePlaytimeRum,
  shouldSampleRum,
} from "@/lib/learn-and-play/playtimeRum";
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
  const [confirmedFallback, setConfirmedFallback] = useState(false);
  const [pinnedThemeId, setPinnedThemeId] = useState<LapThemeId | null>(null);
  const [pinnedIllustrated, setPinnedIllustrated] = useState<boolean | null>(null);
  const [loadingSince] = useState(() => Date.now());
  const rumClockStart = useRef(
    typeof performance !== "undefined" ? performance.now() : Date.now(),
  );
  const [slowLoading, setSlowLoading] = useState(false);
  const rumStarted = useRef(false);
  // One sampling decision and session id per mount, shared by the mount sample and the transitions.
  const [rumSampled] = useState(() => shouldSampleRum());
  const [rumSessionId] = useState(() => newRumSessionId());
  const trialFinishedAt = useRef<number | null>(null);

  const themeQuery = useResolvedLapTheme(activeChildId);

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

  useEffect(() => {
    if (themeQuery.status !== "loading") return;
    const t = window.setTimeout(() => setSlowLoading(true), 8000);
    return () => window.clearTimeout(t);
  }, [themeQuery.status, loadingSince]);

  const resolution: ThemeResolutionPayload | null =
    themeQuery.status === "ready" && themeQuery.data
      ? themeQuery.data
      : confirmedFallback
        ? fallbackThemeResolution()
        : null;

  useEffect(() => {
    if (resolution && pinnedThemeId == null) {
      setPinnedThemeId(resolution.themeId);
      setPinnedIllustrated(resolution.illustratedWorld);
    }
  }, [resolution, pinnedThemeId]);

  const snap = useMemo(() => {
    if (!subdomainId || !isSubdomainId(subdomainId)) return null;
    return {
      subdomainId,
      independentLevel: 1 as ComplexityLevel,
      supportedLevel: 1 as ComplexityLevel,
    };
  }, [subdomainId]);

  const theme = pinnedThemeId;
  const illustratedWorld = pinnedIllustrated === true;
  const planned = snap ? nextTargetLevel(snap.independentLevel, snap.supportedLevel) : null;

  const attachPlayRoot = (node: HTMLDivElement | null) => {
    if (!node || rumStarted.current || !theme) return;
    rumStarted.current = true;
    try {
      schedulePlaytimeRum({
        themeId: theme,
        visualVariant: illustratedWorld ? "illustrated" : "css_fallback",
        trafficType: "household",
        root: node,
        startedAt: rumClockStart.current,
        sampled: rumSampled,
        rumSessionId,
      });
    } catch {
      // RUM must never take down the activity.
    }
  };

  // Trial finished → result rendered (AUX-146). Effects run after the DOM commit, so this ends once the
  // reward or the error is on the page; the save round-trip is included.
  useEffect(() => {
    const finishedAt = trialFinishedAt.current;
    if (finishedAt == null || !theme || (!lastGrowth && !error)) return;
    trialFinishedAt.current = null;
    reportTrialResultTransition({
      sampled: rumSampled,
      rumSessionId,
      themeId: theme,
      visualVariant: illustratedWorld ? "illustrated" : "css_fallback",
      startedAt: finishedAt,
      endedAt: performance.now(),
      status: lastGrowth ? "ok" : "error",
    });
  }, [lastGrowth, error, theme, illustratedWorld, rumSampled, rumSessionId]);

  const quest = useMemo(() => {
    if (!routeOk || !planned || !domainId || !subdomainId || !theme) return null;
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
    if (!routeOk || !planned || !domainId || !subdomainId || !theme) return null;
    if (!isDomainId(domainId) || !isSubdomainId(subdomainId)) return null;
    return resolveActivityDefinition({
      domainId,
      subdomainId,
      level: planned,
      themeId: theme,
    });
  }, [routeOk, planned, domainId, subdomainId, theme]);

  if (!routeOk || !snap) {
    return (
      <PlayLayout>
        <p className="text-sm text-slate-300">Loading quest…</p>
      </PlayLayout>
    );
  }

  if (themeQuery.status === "loading" && !confirmedFallback) {
    return (
      <PlayLayout>
        <p className="text-sm text-slate-300">Loading play world…</p>
        {slowLoading ? (
          <p className="mt-2 text-sm text-slate-400">Still loading…</p>
        ) : null}
      </PlayLayout>
    );
  }

  if ((themeQuery.status === "error" || themeQuery.status === "offline") && !confirmedFallback) {
    return (
      <PlayLayout>
        <p className="text-sm text-slate-200" role="alert">
          {themeQuery.status === "offline"
            ? "You’re offline. Couldn’t load play world."
            : "Couldn’t load play world."}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded bg-sky-600 px-3 py-2 text-sm text-white"
            onClick={() => void themeQuery.refetch()}
          >
            Retry
          </button>
          <button
            type="button"
            className="rounded border border-slate-500 px-3 py-2 text-sm text-slate-200"
            onClick={() => setConfirmedFallback(true)}
          >
            Continue with {themeLabel(FALLBACK_THEME_ID)} (may be wrong)
          </button>
        </div>
      </PlayLayout>
    );
  }

  if (!quest || !activity || !planned || !theme || !domainId || !subdomainId) {
    return (
      <PlayLayout>
        <p className="text-sm text-slate-300">Loading quest…</p>
      </PlayLayout>
    );
  }

  return (
    <PlayLayout currentStars={stars} nextMilestone={150}>
      <div ref={attachPlayRoot}>
      {confirmedFallback ? (
        <p className="mb-2 text-xs text-amber-200" role="status">
          Using {themeLabel(FALLBACK_THEME_ID)} fallback — world may not match preferences.
        </p>
      ) : null}
      <button
        type="button"
        className="text-sm underline"
        onClick={() => setLocation(`/play/domain/${domainId}`)}
      >
        ← Back to path
      </button>
      <StorybookFrame
        themeId={theme}
        domainId={isDomainId(domainId) ? domainId : undefined}
        illustratedWorld={illustratedWorld}
      >
        <QuestController
          quest={quest}
          activity={activity}
          helpLevel={help.currentLevel}
          busy={busy}
          error={error}
          lastGrowth={lastGrowth}
          childId={activeChildId}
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
            trialFinishedAt.current = performance.now();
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
      </StorybookFrame>
      </div>
    </PlayLayout>
  );
}
