import { motion } from "framer-motion";
import { useLocation } from "wouter";
import { Gamepad2 } from "lucide-react";
import type { DomainId } from "@shared/learn-and-play";
import type { AssessmentDomainScores } from "@shared/schema";
import type { LearnerSupportAction } from "@shared/instructional-safety/learnerSupportActions";
import { PlayGalaxyView } from "@/components/learn-and-play/PlayGalaxyView";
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

  function handleSelect(domainId: DomainId) {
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

  return (
    <motion.div
      key="world-galaxy"
      {...modePanelMotion(reduceMotion, "slide")}
      className="relative flex items-center justify-center"
      data-testid="play-section"
    >
      <PlayGalaxyView
        childId={childId}
        variant="tablet"
        showStarJar
        domainScores={domainScores}
        profileComplexity={profileComplexity}
        onSelectDomain={handleSelect}
      />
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
