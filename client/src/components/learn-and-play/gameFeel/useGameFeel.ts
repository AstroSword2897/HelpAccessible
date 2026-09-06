import { useMemo } from "react";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { loadQuietModePersisted } from "@/lib/learn-and-play/play-comm/quietModePersist";
import { choiceVariants, reducedChoiceVariants } from "./motion";
import { MAX_PARTICLES, createParticleBurst } from "./particles";

export function useGameFeel(childId?: number | null) {
  const reducedMotion = usePrefersReducedMotion();
  const quietActive = useMemo(() => {
    if (childId == null) return true; // calm default when unknown
    const persisted = loadQuietModePersisted(childId);
    // Calm-by-default: treat missing persist as quiet (particles off).
    return persisted?.active !== false;
  }, [childId]);

  const particlesAllowed = !reducedMotion && !quietActive;

  return {
    reducedMotion,
    quietActive,
    particlesAllowed,
    maxParticles: particlesAllowed ? MAX_PARTICLES : 0,
    variants: reducedMotion ? reducedChoiceVariants : choiceVariants,
    createBurst: (count: number, seed?: string) =>
      createParticleBurst(particlesAllowed ? count : 0, seed),
  };
}

export { MAX_PARTICLES, createParticleBurst };
