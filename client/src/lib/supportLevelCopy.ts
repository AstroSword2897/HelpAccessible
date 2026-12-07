/**
 * docs/CAREGIVER_WORDING.md: the skill assessment is a caregiver-reported setup tool. Its Level 1–3 result is an app
 * setting (how much help the interface shows), so it is labelled by day-to-day support and described by what the
 * app does, never as a clinical category. Every screen that names a level imports it from here.
 */
export type SupportLevelCopy = { title: string; description: string };

export const SUPPORT_LEVEL_COPY: Readonly<Record<1 | 2 | 3, SupportLevelCopy>> = {
  1: {
    title: "Lower day-to-day support",
    description: "AuXel starts with fewer prompts and a compact board, with more choices on screen at once.",
  },
  2: {
    title: "Moderate day-to-day support",
    description: "AuXel starts with guided steps, a short instruction on Talk, and slightly larger tiles.",
  },
  3: {
    title: "Higher day-to-day support",
    description: "AuXel starts with step-by-step guidance, the most prompting, and the largest tiles.",
  },
};

/** Shown with every assessment result. */
export const ASSESSMENT_RESULT_SOURCE =
  "These results come only from your answers. They are not a medical or professional assessment.";

export function supportLevelLabel(level: number | null | undefined): string | null {
  return level === 1 || level === 2 || level === 3 ? SUPPORT_LEVEL_COPY[level].title : null;
}
