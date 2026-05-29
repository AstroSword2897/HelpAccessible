import { z } from "zod";

export const interventionIdSchema = z.enum([
  "PRE_TRANSITION_VISUAL_SCHEDULE",
  "REDUCE_TABLET_COMPLEXITY",
  "PRACTICE_COMMUNICATION_PHRASES",
  "START_SHORT_LEARN_LESSON",
  "ENABLE_REGULATION_MODE",
  "PREPARE_QUIET_SPACE",
  "LOG_ABC_WITH_CONTEXT_TAGS",
  "REVIEW_SENSORY_ENVIRONMENT",
  "CELEBRATE_STEADY_COMMUNICATION",
  "PAIR_ESCAPE_LOOP_WITH_REQUESTING",
]);

export type InterventionId = z.infer<typeof interventionIdSchema>;

export const INTERVENTION_CATALOG: Record<
  InterventionId,
  {
    title: string;
    caregiverAction: string;
    /** Deep link or dashboard path the caregiver should use. */
    href: string;
  }
> = {
  PRE_TRANSITION_VISUAL_SCHEDULE: {
    title: "Use a transition visual before changes",
    caregiverAction: "Show a simple first-then or countdown before the known trigger.",
    href: "/dashboard/config",
  },
  REDUCE_TABLET_COMPLEXITY: {
    title: "Reduce tablet complexity for now",
    caregiverAction: "Lower simultaneous choices in Configuration to match current regulation.",
    href: "/dashboard/config",
  },
  PRACTICE_COMMUNICATION_PHRASES: {
    title: "Practice Talk phrases on the tablet",
    caregiverAction: "Open the child tablet and use 2–3 Talk buttons during calm moments.",
    href: "/child",
  },
  START_SHORT_LEARN_LESSON: {
    title: "Complete one short Learn cycle",
    caregiverAction: "Start Learn and finish one short practice round.",
    href: "/child",
  },
  ENABLE_REGULATION_MODE: {
    title: "Offer regulation mode on the tablet",
    caregiverAction: "Use regulation/calm mode when early signs appear, before escalation.",
    href: "/child",
  },
  PREPARE_QUIET_SPACE: {
    title: "Prepare a quiet recovery space",
    caregiverAction: "Identify a low-sensory spot to use after high-intensity moments.",
    href: "/dashboard/abc-log",
  },
  LOG_ABC_WITH_CONTEXT_TAGS: {
    title: "Log ABC with context tags",
    caregiverAction: "Capture antecedent, behavior, consequence, and tags after the next episode.",
    href: "/dashboard/abc-log",
  },
  REVIEW_SENSORY_ENVIRONMENT: {
    title: "Review sensory environment",
    caregiverAction: "Check sound, lighting, and demand level around tagged triggers.",
    href: "/dashboard/config",
  },
  CELEBRATE_STEADY_COMMUNICATION: {
    title: "Reinforce steady communication",
    caregiverAction: "Acknowledge successful Talk use; keep phrases visible and rewarding.",
    href: "/child",
  },
  PAIR_ESCAPE_LOOP_WITH_REQUESTING: {
    title: "Pair the trigger moment with a request phrase",
    caregiverAction: "Before the known trigger, prompt one tablet request phrase.",
    href: "/child",
  },
};
