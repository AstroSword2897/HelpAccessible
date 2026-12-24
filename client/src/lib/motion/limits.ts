import type { Variants } from "framer-motion";
import type { MotionTier } from "./tier";

/** The only place UI refresh timing and travel limits live (docs/UI_REFRESH.md, "Motion limits"). */
export const MOTION = {
  pressDownMs: 80,
  pressUpMs: 120,
  feedbackMaxMs: 250,
  rewardMaxMs: 700,
  ambientMinMs: 400,
  feedbackTravelPx: 8,
  entryTravelPx: 12,
  progressFillMs: 300,
  breathingMs: 4000,
} as const;

/** Critically damped (damping = 2 * sqrt(stiffness * mass)): settles without overshoot. */
export const criticalSpring = { type: "spring", stiffness: 420, damping: 41, mass: 1 } as const;

export const pressVariants = {
  calm: { idle: {}, press: {} },
  standard: { idle: { y: 0 }, press: { y: 3 } },
  lively: { idle: { y: 0 }, press: { y: 3 } },
} satisfies Record<MotionTier, Variants>;
