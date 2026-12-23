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

/**
 * Caregiver-facing text for each intervention. The same ids key the other canonical definitions:
 * - importance: `TOOLKIT_PRIORITY` in `./engine/toolkitPriority.ts` (one priority per intervention, blm-ruleset-10);
 * - instructional strategy: `INTERVENTION_STRATEGY_MAP` in `../instructional-safety/strategyMaps.ts`, reviewed in
 *   `STRATEGY_REGISTRY` (`sourceIds`).
 * `./interventionToolkit.test.ts` checks that all four cover the same interventions.
 */
export const INTERVENTION_CATALOG: Record<
  InterventionId,
  {
    title: string;
    caregiverAction: string;
    /** Deep link or dashboard path the caregiver should use. */
    href: string;
    /**
     * The step happens with the child, away from the app (no screen in V1 does it). The card then offers no
     * "Do this" link, which would send the parent somewhere that cannot do the step; the action text is the step.
     */
    offline?: true;
  }
> = {
  PRE_TRANSITION_VISUAL_SCHEDULE: {
    title: "Show what's coming before a change",
    caregiverAction: "Before a change you know is coming, show a picture schedule, a first-then card, or a countdown.",
    href: "/dashboard/config",
    offline: true,
  },
  REDUCE_TABLET_COMPLEXITY: {
    title: "Show fewer choices on the tablet for now",
    caregiverAction: "In Configuration, lower how many buttons the tablet shows at once while things are harder.",
    href: "/dashboard/config",
  },
  PRACTICE_COMMUNICATION_PHRASES: {
    title: "Practice Talk phrases on the tablet",
    caregiverAction: "At a calm moment, open the tablet and use 2 or 3 Talk buttons together with your child.",
    href: "/child",
  },
  START_SHORT_LEARN_LESSON: {
    title: "Finish one short Learn lesson",
    caregiverAction: "Start Learn and finish one short practice round.",
    href: "/child",
  },
  ENABLE_REGULATION_MODE: {
    title: "Offer the calm break on the tablet",
    caregiverAction: "When you see the first signs of a hard moment, open the calm break before it builds.",
    href: "/child",
  },
  PREPARE_QUIET_SPACE: {
    title: "Set up a quiet spot",
    caregiverAction: "Pick a calm, low-noise place your child can go to after a hard moment.",
    href: "/dashboard/abc-log",
    offline: true,
  },
  LOG_ABC_WITH_CONTEXT_TAGS: {
    title: "Log the next hard moment, with tags",
    caregiverAction: "After the next hard moment, write what happened before, what your child did, what happened after, and add tags.",
    href: "/dashboard/abc-log",
  },
  REVIEW_SENSORY_ENVIRONMENT: {
    title: "Check noise, light, and what's being asked",
    caregiverAction: "In the places your tags point to, check the noise, the light, and how much is being asked of your child.",
    href: "/dashboard/config",
    offline: true,
  },
  CELEBRATE_STEADY_COMMUNICATION: {
    title: "Praise Talk use",
    caregiverAction: "When your child uses Talk, respond right away and praise it. Keep their phrases easy to find.",
    href: "/child",
    offline: true,
  },
  PAIR_ESCAPE_LOOP_WITH_REQUESTING: {
    title: "Practice asking for a break before hard moments",
    caregiverAction: "Just before the moment that usually turns hard, help your child tap a phrase to ask for a break.",
    href: "/child",
  },
};
