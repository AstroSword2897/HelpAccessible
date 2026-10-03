import { useMemo } from "react";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { usePlaytimeChildView } from "@/hooks/use-playtime-settings";
import { loadQuietModePersisted } from "@/lib/learn-and-play/play-comm/quietModePersist";
import { choiceVariants, reducedChoiceVariants } from "./motion";
import { MAX_PARTICLES, createParticleBurst } from "./particles";

export function useGameFeel(childId?: number | null) {
  const prefersReducedMotion = usePrefersReducedMotion();
  // Caregiver settings (AU-PLAY-02). Until they load, or if they can't be loaded, behave as before.
  const { data: caregiver } = usePlaytimeChildView(childId ?? null);
  const reducedMotion = prefersReducedMotion || caregiver?.reducedMotion === true;
  const calm = caregiver?.sensoryIntensity === "calm";
  const quietActive = useMemo(() => {
    if (childId == null) return true; // calm default when unknown
    const persisted = loadQuietModePersisted(childId);
    // Calm-by-default: treat missing persist as quiet (particles off).
    return persisted?.active !== false;
  }, [childId]);

  const particlesAllowed = !reducedMotion && !quietActive && !calm;

  return {
    reducedMotion,
    quietActive,
    particlesAllowed,
    maxParticles: particlesAllowed ? MAX_PARTICLES : 0,
    /** Caregiver sound setting. Playtime has no sound effects yet; any added must check this. */
    soundEnabled: caregiver?.soundEnabled ?? true,
    variants: reducedMotion ? reducedChoiceVariants : choiceVariants,
    createBurst: (count: number, seed?: string) =>
      createParticleBurst(particlesAllowed ? count : 0, seed),
  };
}

export { MAX_PARTICLES, createParticleBurst };
