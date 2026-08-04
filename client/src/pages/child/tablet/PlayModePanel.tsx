import { useLocation } from "wouter";
import { motion } from "framer-motion";
import { Gamepad2 } from "lucide-react";
import type { DomainId } from "@shared/learn-and-play";
import type { AssessmentDomainScores } from "@shared/schema";
import { PlayGalaxyView } from "@/components/learn-and-play/PlayGalaxyView";
import { modePanelMotion } from "./modeMotion";

type Props = {
  reduceMotion: boolean;
  childId: number;
  canStartGames: boolean;
  domainScores?: AssessmentDomainScores | null;
  profileComplexity?: number | null;
  onDomainSelect?: (domainId: DomainId) => void;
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
}: Props) {
  const [, setLocation] = useLocation();

  function handleSelect(domainId: DomainId) {
    onDomainSelect?.(domainId);
    // Stay on tablet Play; domain query is a bookmark for the next PR's domain view.
    setLocation(`/child?mode=games&domain=${domainId}`);
  }

  return (
    <motion.div
      key="games"
      {...modePanelMotion(reduceMotion, "slide")}
      className="h-full flex items-center justify-center"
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
        <PlayGalaxyView
          childId={childId}
          variant="tablet"
          showStarJar
          domainScores={domainScores}
          profileComplexity={profileComplexity}
          onSelectDomain={handleSelect}
        />
      )}
    </motion.div>
  );
}
