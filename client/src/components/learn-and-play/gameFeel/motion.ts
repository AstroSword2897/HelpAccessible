import type { Transition, Variants } from "framer-motion";

export const gameFeelTransition: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 28,
};

/** Selection / press / success / failure / reward / enter / exit */
export const choiceVariants: Variants = {
  idle: { scale: 1, y: 0, x: 0 },
  focus: { scale: 1.03, y: -2 },
  press: { scale: 0.96, y: 1 },
  success: { scale: 1.06, y: -4 },
  failure: { x: [0, -6, 6, -4, 4, 0], transition: { duration: 0.35 } },
  reward: { scale: [1, 1.08, 1], transition: { duration: 0.45 } },
  enter: { opacity: 0, y: 8 },
  exit: { opacity: 0, scale: 0.95 },
};

export const reducedChoiceVariants: Variants = {
  idle: { scale: 1 },
  focus: { scale: 1 },
  press: { scale: 1 },
  success: { scale: 1 },
  failure: { scale: 1 },
  reward: { scale: 1 },
  enter: { opacity: 1 },
  exit: { opacity: 1 },
};
