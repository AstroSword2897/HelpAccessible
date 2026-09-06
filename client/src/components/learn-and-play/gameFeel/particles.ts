export const MAX_PARTICLES = 24;

export type ParticleSpec = {
  id: string;
  dx: number;
  dy: number;
  delay: number;
};

/**
 * Burst-only particle specs. Cap is hard: requests above MAX_PARTICLES are clamped.
 * Callers that want zero (Quiet Mode / reduced-motion) pass count 0.
 */
export function createParticleBurst(count: number, seed = "steam"): ParticleSpec[] {
  const n = Math.max(0, Math.min(MAX_PARTICLES, Math.floor(count)));
  const out: ParticleSpec[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i + 1) / (n + 1);
    out.push({
      id: `${seed}-${i}`,
      dx: Math.sin(t * Math.PI * 2) * (12 + (i % 5) * 4),
      dy: -18 - (i % 7) * 6,
      delay: i * 0.02,
    });
  }
  return out;
}
