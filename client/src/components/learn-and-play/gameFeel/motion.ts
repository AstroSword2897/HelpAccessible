import type { Transition, Variants } from "framer-motion";

export const gameFeelTransition: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 28,
};

/** Selection / press / success / failure / reward / enter / exit */
export const choiceVariants: Variants = {
  // Every non-enter/exit state restates opacity: 1 — framer-motion only animates
  // properties present in the target variant, so without this a button that starts
  // at "enter" (opacity: 0) and transitions to "idle" would stay invisible forever,
  // since "idle" never otherwise mentions opacity.
  idle: { scale: 1, y: 0, x: 0, opacity: 1 },
  focus: { scale: 1.03, y: -2, opacity: 1 },
  press: { scale: 0.96, y: 1, opacity: 1 },
  success: { scale: 1.06, y: -4, opacity: 1 },
  failure: { x: [0, -6, 6, -4, 4, 0], opacity: 1, transition: { duration: 0.35 } },
  reward: { scale: [1, 1.08, 1], opacity: 1, transition: { duration: 0.45 } },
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
