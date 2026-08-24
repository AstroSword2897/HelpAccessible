import { useLocation } from "wouter";
import { motion } from "framer-motion";
import { Gamepad2 } from "lucide-react";
import type { DomainId } from "@shared/learn-and-play";
import type { AssessmentDomainScores } from "@shared/schema";
import type { LearnerSupportAction } from "@shared/instructional-safety/learnerSupportActions";
import { PlayGalaxyView } from "@/components/learn-and-play/PlayGalaxyView";
import { FastSupportTray } from "@/components/learn-and-play/play-comm/FastSupportTray";
import { isLearnAndPlayUiEnabled } from "@/lib/learn-and-play/featureFlag";
import { dispatchFastSupport } from "@/lib/learn-and-play/play-comm/dispatchFastSupport";
import { getOrCreateLapSessionId } from "@/lib/learn-and-play/play-comm/sessionId";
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
 * Tablet Play tab — Learn & Play galaxy shell (replaces Break Time mini-game).
 * Domain drills land in a later PR; taps stay on the tablet and report via tablet events.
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

  function handleSelect(domainId: DomainId) {
    onDomainSelect?.(domainId);
    if (isLearnAndPlayUiEnabled()) {
      setLocation(`/play/domain/${domainId}`);
    }
  }

  return (
    <motion.div
      key="games"
      {...modePanelMotion(reduceMotion, "slide")}
      className="h-full flex items-center justify-center relative"
    >
      {!canStartGames ? (
        <div className="text-center glass-card p-12 rounded-3xl max-w-2xl w-full border-2 border-amber-200 bg-amber-50/50">
          <Gamepad2 className="w-20 h-20 text-slate-400 mx-auto mb-6" />
          <h2 className="text-2xl font-display font-bold text-foreground mb-4">Play is resting</h2>
          <p className="text-muted-foreground">
            The tablet is in a calmer mode right now. Play comes back when supports settle.
          </p>
        </div>
      ) : (
        <>
          <PlayGalaxyView
            childId={childId}
            variant="tablet"
            showStarJar
            domainScores={domainScores}
            profileComplexity={profileComplexity}
            onSelectDomain={handleSelect}
          />
          {onLearnerSupport ? (
            isLearnAndPlayUiEnabled() ? (
              <div className="absolute bottom-4 left-4 right-4">
                <FastSupportTray
                  onSelect={(item) => {
                    void dispatchFastSupport({
                      item,
                      childId: String(childId),
                      sessionId: getOrCreateLapSessionId(childId),
                      onLearnerSupport,
                    });
                  }}
                />
              </div>
            ) : (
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
            )
          ) : null}
        </>
      )}
    </motion.div>
  );
}
