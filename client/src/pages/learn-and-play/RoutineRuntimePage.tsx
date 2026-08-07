import { useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import {
  calculateStars,
  buildEconomySnapshot,
  storageKeyForChild,
  type ComplexityLevel,
  type DomainId,
  type StarEarnRecord,
  type SubdomainId,
  type TrialResult,
} from "@shared/learn-and-play";
import { PlayLayout } from "@/components/learn-and-play/PlayLayout";
import { ThemeEngine } from "@/components/learn-and-play/ThemeEngine";
import { useActiveChild } from "@/hooks/use-active-child";
import { enqueueTrial } from "@/lib/learn-and-play/offlineQueue";
import { trackLapEvent } from "@/lib/learn-and-play/analytics";
import type { LapThemeId } from "@shared/learn-and-play";
import "@/components/learn-and-play/learn-and-play.css";

interface RoutinePayload {
  name: string;
  targetComplexity: ComplexityLevel;
  themeId: LapThemeId | string;
  domainId: DomainId;
  steps: Array<{ id: string; text: string; imageUrl: string }>;
}

export default function RoutineRuntimePage() {
  const { activeChildId } = useActiveChild();
  const search = useSearch();
  const [, setLocation] = useLocation();
  const [stepIndex, setStepIndex] = useState(0);
  const [stars, setStars] = useState(0);

  const payload = useMemo(() => {
    const raw = new URLSearchParams(search).get("data");
    if (!raw) return null;
    try {
      return JSON.parse(decodeURIComponent(raw)) as RoutinePayload;
    } catch {
      return null;
    }
  }, [search]);

  if (!activeChildId || !payload) {
    return (
      <PlayLayout>
        <p>Missing routine.</p>
        <button type="button" onClick={() => setLocation("/play")}>
          Home
        </button>
      </PlayLayout>
    );
  }

  const step = payload.steps[stepIndex];
  const theme = (payload.themeId === "dino_dig" || payload.themeId === "train_station"
    ? payload.themeId
    : "default") as LapThemeId;

  return (
    <PlayLayout currentStars={stars} nextMilestone={150}>
      <h1 className="text-xl font-semibold">{payload.name}</h1>
      <ThemeEngine theme={theme}>
        {step ? (
          <div className="text-center">
            <img src={step.imageUrl} alt="" className="mx-auto mb-3 h-32 w-32 rounded bg-white/20" />
            <p className="text-lg">{step.text}</p>
            <button
              type="button"
              className="mt-4 rounded bg-emerald-500 px-4 py-2 text-slate-950"
              onClick={async () => {
                if (stepIndex < payload.steps.length - 1) {
                  setStepIndex((i) => i + 1);
                  return;
                }
                const routineSessionId = crypto.randomUUID();
                const trials: TrialResult[] = payload.steps.map((s) => ({
                  trialId: crypto.randomUUID(),
                  childId: activeChildId,
                  domainId: payload.domainId,
                  subdomainId: "dl_chores" as SubdomainId,
                  plannedLevel: payload.targetComplexity,
                  selectedOptionId: s.id,
                  correct: true,
                  startedAtMs: Date.now(),
                  firstResponseLatencyMs: 0,
                  endedAtMs: Date.now(),
                  finalHelpLevel: "INDEPENDENT",
                  promptStepCount: 0,
                  errorCorrectionCount: 0,
                  didFade: false,
                  context: "game",
                  themeId: theme,
                  routineSessionId,
                }));
                for (const trial of trials) {
                  await enqueueTrial(trial);
                }
                const starsAwarded = calculateStars("INDEPENDENT", false, false);
                const earn: StarEarnRecord = {
                  earnId: crypto.randomUUID(),
                  childId: activeChildId,
                  trialId: trials[0]!.trialId,
                  starsAwarded,
                  awardedAtIso: new Date().toISOString(),
                  economySnapshot: buildEconomySnapshot("INDEPENDENT", false, false),
                };
                try {
                  const key = storageKeyForChild(activeChildId, "earns");
                  const existing = JSON.parse(localStorage.getItem(key) || "[]") as StarEarnRecord[];
                  existing.push(earn);
                  localStorage.setItem(key, JSON.stringify(existing));
                  const total = existing.reduce((n, e) => n + e.starsAwarded, 0);
                  localStorage.setItem(storageKeyForChild(activeChildId, "stars"), String(total));
                  setStars(total);
                } catch {
                  setStars(starsAwarded);
                }
                trackLapEvent("routine_completed", { routineSessionId });
                trackLapEvent("stars_awarded", { stars: starsAwarded });
                setLocation("/play");
              }}
            >
              {stepIndex < payload.steps.length - 1 ? "Next" : "Finish"}
            </button>
          </div>
        ) : null}
      </ThemeEngine>
    </PlayLayout>
  );
}
