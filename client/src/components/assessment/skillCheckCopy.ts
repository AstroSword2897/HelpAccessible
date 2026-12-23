/**
 * Caregiver-facing copy for skill check v2 (docs/assessment/SKILL_CHECK_V2.md). Area keys never change; only the
 * titles shown to caregivers do.
 */
import type { AssessmentFixedDomainKey } from "@shared/assessment/fixedForm";

export type SkillCheckAnswer = 1 | 2 | 3 | "unsure";

export const AREA_COPY: Record<AssessmentFixedDomainKey, { title: string; covers: string }> = {
  communication: {
    title: "Communication",
    covers: "Asking, refusing, understanding and telling. Any way your child communicates counts: speech, signs, pictures, a device, or gestures.",
  },
  social: {
    title: "Being with others",
    covers: "Sharing attention, taking turns, greeting, noticing other people and playing together.",
  },
  adaptive: {
    title: "Daily living & coping",
    covers: "Eating, dressing, the toilet, waiting, changes, calming down and staying safe.",
  },
  play: {
    title: "Play",
    covers: "Exploring, using toys, pretending, building and games.",
  },
  physical: {
    title: "Movement & body",
    covers: "Using hands, moving, balance, and handling loud or busy places.",
  },
  advanced: {
    title: "Thinking & planning",
    covers: "Attention, choices, solving problems, early learning and planning.",
  },
};

export const ANSWER_OPTIONS: ReadonlyArray<{ value: Exclude<SkillCheckAnswer, "unsure">; label: string; hint: string }> = [
  { value: 1, label: "Not yet", hint: "Doesn't do this yet" },
  { value: 2, label: "With help", hint: "With a reminder, a model to copy, or a hand" },
  { value: 3, label: "On their own", hint: "Usually does it without help when it's needed" },
];

export const NOT_SURE = { label: "Not sure", hint: "Haven't seen it, or it doesn't come up. Not counted." } as const;

/** Area result in words. null = not scored. */
export function areaResultWords(score: number | null | undefined): string {
  if (score === 3) return "Mostly on their own";
  if (score === 2) return "Often with help";
  if (score === 1) return "Mostly not yet";
  return "Not scored: not enough answers";
}

export const NOTES_PRIVACY_HINT = "Please don't include names, addresses, or medical record numbers.";
export const NOT_ENOUGH_ANSWERS =
  "Not enough answers to score any area yet. \"Not sure\" answers aren't counted. Go back and answer a few more.";
export const SAVE_FAILED = "Assessment not saved. Your answers are still here. Try again in a moment.";
export const NO_PROFILE = "Assessment not saved: choose your child's profile first. Your answers are still here.";
