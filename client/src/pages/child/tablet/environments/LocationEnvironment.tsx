import { useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { LapThemeId } from "@shared/learn-and-play/themeRegistry";
import { themeLabel } from "@shared/learn-and-play/themeRegistry";
import {
  hotspotsForLocation,
  isAssessedInteraction,
  pickVariant,
  type EnvironmentHotspot,
} from "@shared/learn-and-play/environmentActivity";
import type { SensoryIntensity } from "@shared/learn-and-play/playtimeSettings";
import {
  PlaytimeEnvironmentScene,
  hotspotPosition,
} from "@/components/learn-and-play/PlaytimeEnvironmentScene";
import {
  EmbeddedActivityCard,
  type EmbeddedActivityResult,
} from "@/components/learn-and-play/EmbeddedActivityCard";
import { completeActivityTrial } from "@/services/learn-and-play/completeActivityTrial";
import { schedulePlaytimeRum } from "@/lib/learn-and-play/playtimeRum";

export type SensoryControls = {
  sensoryIntensity: SensoryIntensity;
  reducedMotion: boolean;
  soundEnabled: boolean;
};

type Props = {
  locationId: LapThemeId;
  childId: number;
  unlockedObjectIds: string[];
  sensoryControls: SensoryControls | null;
  osReducedMotion: boolean;
  /** Lets the caller (PlayModePanel) refetch world-state so newly-unlocked objects appear live. */
  onActivityCompleted?: () => void;
};

/**
 * One parametrized environment for either location — both share this shell and only differ
 * in art (PlaytimeEnvironmentScene) and hotspot catalog (environmentActivity.ts), matching the
 * "two places in one universe" framing rather than two near-duplicate components.
 */
export function LocationEnvironment({
  locationId,
  childId,
  unlockedObjectIds,
  sensoryControls,
  osReducedMotion,
  onActivityCompleted,
}: Props) {
  const hotspots = hotspotsForLocation(locationId);
  const [activeHotspotId, setActiveHotspotId] = useState<string | null>(null);
  /** How many times each hotspot has been opened this visit — drives variant rotation. */
  const [openCounts, setOpenCounts] = useState<Record<string, number>>({});
  /** The last activity's trial could not be saved or queued (e.g. IndexedDB refused the write). */
  const [saveFailed, setSaveFailed] = useState(false);
  const activeHotspot = hotspots.find((h) => h.id === activeHotspotId) ?? null;
  const activeVariant = activeHotspot
    ? pickVariant(activeHotspot, (openCounts[activeHotspot.id] ?? 1) - 1)
    : null;
  const reducedMotion = osReducedMotion || (sensoryControls?.reducedMotion ?? false);
  // Particles are motion too: the combined reduced-motion setting (OS or caregiver) turns them
  // off, as does the caregiver's calm intensity.
  const disableParticles = reducedMotion || sensoryControls?.sensoryIntensity === "calm";

  const rumStarted = useRef(false);
  const rumClockStart = useRef(typeof performance !== "undefined" ? performance.now() : Date.now());
  const attachRoot = (node: HTMLDivElement | null) => {
    if (!node || rumStarted.current) return;
    rumStarted.current = true;
    try {
      schedulePlaytimeRum({
        themeId: locationId,
        visualVariant: "illustrated",
        trafficType: "household",
        root: node,
        startedAt: rumClockStart.current,
      });
    } catch {
      // RUM must never take down the environment.
    }
  };

  function openHotspot(hotspotId: string) {
    setSaveFailed(false);
    setOpenCounts((counts) => ({ ...counts, [hotspotId]: (counts[hotspotId] ?? 0) + 1 }));
    setActiveHotspotId(hotspotId);
  }

  async function handleComplete(hotspot: EnvironmentHotspot, result: EmbeddedActivityResult) {
    // Discoveries and explore cards are play, not trials: no stars, high-water or world credit.
    if (!isAssessedInteraction(hotspot.kind)) return;
    try {
      await completeActivityTrial({
        childId,
        domainId: hotspot.domainId,
        subdomainId: hotspot.subdomainId,
        plannedLevel: 1,
        independentLevel: 1,
        helpLevel: "INDEPENDENT",
        promptStepCount: 0,
        themeId: locationId,
        choice: result,
      });
    } catch {
      // Never block exploring, but never hide it either: the trial was neither saved nor queued,
      // so it won't count and no world unlock will follow. Say so, and let the child retry.
      setSaveFailed(true);
    } finally {
      onActivityCompleted?.();
    }
  }

  return (
    <PlaytimeEnvironmentScene locationId={locationId} unlockedObjectIds={unlockedObjectIds} reducedMotion={reducedMotion}>
      <div ref={attachRoot} className="relative h-full w-full" data-testid={`location-environment-${locationId}`}>
        <h2 className="sr-only">{themeLabel(locationId)}</h2>
        {saveFailed ? (
          <p
            role="status"
            data-testid="activity-save-failed"
            className="absolute inset-x-4 top-4 z-20 rounded-xl border border-amber-300 bg-slate-950/90 px-4 py-2 text-base text-slate-50"
          >
            That one didn&apos;t save. Try it again.
          </p>
        ) : null}
        {hotspots.map((hotspot, index) => {
          const pos = hotspotPosition(locationId, hotspot.id);
          return (
            <button
              key={hotspot.id}
              type="button"
              aria-label={hotspot.label}
              data-testid={`hotspot-${hotspot.id}`}
              {...(index === 0 ? { "data-playtime-first-interactive": "" } : {})}
              className="absolute z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-sky-200 bg-slate-900/70 px-4 py-3 text-sm font-semibold text-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
              style={{ left: pos.left, top: pos.top }}
              onClick={() => openHotspot(hotspot.id)}
            >
              {hotspot.label}
            </button>
          );
        })}
        <AnimatePresence>
          {activeHotspot && activeVariant ? (
            // Never taller than the scene (which clips overflow): on a short screen the card scrolls
            // so its controls and close button stay reachable.
            <motion.div
              className="absolute inset-x-4 bottom-4 z-30 max-h-[calc(100%-2rem)] overflow-y-auto overscroll-contain"
              data-testid="embedded-activity-container"
              key={activeHotspot.id}
            >
              <EmbeddedActivityCard
                label={activeHotspot.label}
                variant={activeVariant}
                childId={childId}
                reducedMotion={reducedMotion}
                disableParticles={disableParticles}
                onComplete={(result) => void handleComplete(activeHotspot, result)}
                onDismiss={() => setActiveHotspotId(null)}
              />
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </PlaytimeEnvironmentScene>
  );
}
