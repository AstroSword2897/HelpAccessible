import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { ArrowLeft, Gamepad2 } from "lucide-react";
import type { DomainId } from "@shared/learn-and-play";
import type { LapThemeId } from "@shared/learn-and-play/themeRegistry";
import type { AssessmentDomainScores } from "@shared/schema";
import type { LearnerSupportAction } from "@shared/instructional-safety/learnerSupportActions";
import { PlayGalaxyView } from "@/components/learn-and-play/PlayGalaxyView";
import { PlaytimeUniverseMap } from "@/components/learn-and-play/PlaytimeUniverseMap";
import { CollectionsPanel } from "@/components/learn-and-play/CollectionsPanel";
import { LocationEnvironment } from "./environments/LocationEnvironment";
import {
  useWorldState,
  useVisitLocation,
  useRecordProgress,
  useSetCustomization,
} from "@/hooks/learn-and-play/useWorldState";
import { isLearnAndPlayUiEnabled } from "@/lib/learn-and-play/featureFlag";
import { modePanelMotion } from "./modeMotion";
import "@/components/learn-and-play/learn-and-play.css";

type Props = {
  reduceMotion: boolean;
  childId: number;
  canStartGames: boolean;
  domainScores?: AssessmentDomainScores | null;
  profileComplexity?: number | null;
  onDomainSelect?: (domainId: DomainId) => void;
  onLearnerSupport?: (action: LearnerSupportAction) => void;
};

/**
 * Galaxy section of the merged My World surface.
 *
 * Owns no play-comm chrome: `MyWorldPanel` mounts a single `PlayCommShell` so
 * the AAC drawer and Fast Support tray survive a crash or an adaptive landscape
 * that forbids `startGames` (AAC_ALWAYS_AVAILABLE).
 *
 * AU-PLAY-03: this is a persistent shell, not a cold-start panel. On mount it loads the
 * child's real, server-persisted world state (unlocked/playable locations, last-visited place)
 * and shows the Playtime Universe Map first — Train Station and Dino Dig as two coexisting,
 * persistent locations. "Back to My World" persists the cleared pointer server-side (via
 * useVisitLocation(null)) rather than relying on local state alone, which would otherwise be
 * silently undone the next time this panel remounts and re-seeds from the still-set server value.
 *
 * AU-PLAY-04: selecting a location renders that location's real interactive environment
 * (LocationEnvironment), not the generic domain galaxy — entering Train Station and entering
 * Dino Dig now look and feel different. Embedded activities inside an environment submit
 * trials directly (no route navigation into /play/domain/...), so completing one invalidates
 * the world-state query here to pick up newly-unlocked objects/locations live. The domain galaxy
 * stays below the environment, so structured domain play (/play/domain/...) remains reachable
 * from My World.
 *
 * AU-PLAY-05: the world now accumulates. Finishing an interaction that earns a collectible posts
 * it to the progression ledger (never the activity's result), collections are browsable from the
 * universe map, and a child may dress their world with presets the caregiver has allowed.
 */
export function PlayModePanel({
  reduceMotion,
  childId,
  canStartGames,
  domainScores = null,
  profileComplexity = null,
  onDomainSelect,
  onLearnerSupport,
}: Props) {
  const [, setLocation] = useLocation();
  const lapEnabled = isLearnAndPlayUiEnabled();
  const queryClient = useQueryClient();
  const { data: worldState, isLoading: worldStateLoading } = useWorldState(childId);
  const { mutate: visitLocation } = useVisitLocation(childId);
  const { mutate: recordProgress } = useRecordProgress(childId);
  const { mutate: setCustomization } = useSetCustomization(childId);
  const [selectedLocationId, setSelectedLocationId] = useState<LapThemeId | null | undefined>(undefined);
  const [showCollections, setShowCollections] = useState(false);

  useEffect(() => {
    if (worldState === undefined) return;
    if (selectedLocationId !== undefined) return;
    setSelectedLocationId(worldState?.lastVisitedLocationId ?? null);
  }, [worldState, selectedLocationId]);

  function handleSelectLocation(locationId: LapThemeId) {
    setSelectedLocationId(locationId);
    visitLocation(locationId);
  }

  function handleBackToMyWorld() {
    setSelectedLocationId(null);
    visitLocation(null);
  }

  function handleActivityCompleted() {
    void queryClient.invalidateQueries({ queryKey: ["learnAndPlayWorldState", childId] });
  }

  /** Takes an item id only: what the child earned, never how well they did it. */
  function handleItemEarned(itemId: string) {
    recordProgress(itemId);
  }

  function handleSelectDomain(domainId: DomainId) {
    onDomainSelect?.(domainId);
    if (lapEnabled) {
      setLocation(`/play/domain/${domainId}`);
    }
  }

  if (!canStartGames) {
    return (
      <motion.div
        key="world-galaxy-resting"
        {...modePanelMotion(reduceMotion, "slide")}
        className="flex items-center justify-center"
        data-testid="play-section-resting"
      >
        <div className="text-center glass-card p-12 rounded-3xl max-w-2xl w-full border-2 border-amber-200 bg-amber-50/50">
          <Gamepad2 className="w-20 h-20 text-slate-400 mx-auto mb-6" />
          <h2 className="text-2xl font-display font-bold text-foreground mb-4">Play is resting</h2>
          <p className="text-muted-foreground">
            The tablet is in a calmer mode right now. Play comes back when supports settle.
          </p>
        </div>
      </motion.div>
    );
  }

  if (worldStateLoading || selectedLocationId === undefined) {
    return (
      <motion.div
        key="world-loading"
        {...modePanelMotion(reduceMotion, "slide")}
        className="flex items-center justify-center h-full w-full"
        data-testid="play-section-loading"
      >
        <div
          className="animate-spin h-10 w-10 rounded-full border-2 border-primary border-t-transparent"
          aria-label="Loading My World"
        />
      </motion.div>
    );
  }

  if (showCollections) {
    return (
      <motion.div
        key="world-collections"
        {...modePanelMotion(reduceMotion, "slide")}
        className="relative flex items-center justify-center"
        data-testid="play-section"
      >
        <CollectionsPanel
          earnedItemIds={worldState?.earnedItemIds ?? []}
          playableLocationIds={worldState?.playableLocationIds ?? []}
          onClose={() => setShowCollections(false)}
        />
      </motion.div>
    );
  }

  if (selectedLocationId === null) {
    return (
      <motion.div
        key="world-universe-map"
        {...modePanelMotion(reduceMotion, "slide")}
        className="relative flex items-center justify-center"
        data-testid="play-section"
      >
        <PlaytimeUniverseMap
          locationStates={
            worldState?.locationStates ?? { train_station: "playable", dino_dig: "unavailable" }
          }
          countsByLocation={worldState?.countsByLocation ?? {}}
          onSelectLocation={handleSelectLocation}
          onOpenCollections={() => setShowCollections(true)}
        />
      </motion.div>
    );
  }

  return (
    <motion.div
      key="world-galaxy"
      {...modePanelMotion(reduceMotion, "slide")}
      className="relative flex flex-col items-stretch gap-4"
      data-testid="play-section"
    >
      <button
        type="button"
        onClick={handleBackToMyWorld}
        aria-label="Back to My World"
        data-testid="back-to-my-world"
        className="absolute left-3 top-3 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-slate-900/70 text-slate-50 hover:bg-slate-900"
      >
        <ArrowLeft className="h-6 w-6" />
      </button>
      <LocationEnvironment
        locationId={selectedLocationId}
        childId={childId}
        unlockedObjectIds={worldState?.unlockedObjectIds ?? []}
        sensoryControls={worldState?.sensoryControls ?? null}
        osReducedMotion={reduceMotion}
        onActivityCompleted={handleActivityCompleted}
        onItemEarned={handleItemEarned}
        customizationChoices={worldState?.customizationChoices ?? {}}
        allowedCustomizationOptionIds={worldState?.allowedCustomizationOptionIds ?? []}
        onCustomize={(optionId, valueId) => setCustomization({ optionId, valueId })}
      />
      <section aria-label="All activities" data-testid="domain-activities">
        <PlayGalaxyView
          childId={childId}
          variant="tablet"
          showStarJar
          domainScores={domainScores}
          profileComplexity={profileComplexity}
          onSelectDomain={handleSelectDomain}
        />
      </section>
      {/* Legacy Break/Stop strip only when the play-comm Fast Support tray is absent. */}
      {!lapEnabled && onLearnerSupport ? (
        <div className="absolute bottom-6 right-6 flex gap-3">
          <button
            type="button"
            onClick={() => onLearnerSupport("break_requested")}
            className="px-4 py-2 rounded-xl bg-sky-100 text-sky-950 font-semibold"
          >
            Break
          </button>
          <button
            type="button"
            onClick={() => onLearnerSupport("stop_requested")}
            className="px-4 py-2 rounded-xl bg-rose-100 text-rose-950 font-semibold"
          >
            Stop
          </button>
        </div>
      ) : null}
    </motion.div>
  );
}
