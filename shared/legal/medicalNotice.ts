/**
 * The medical-professional notice (docs/legal/MEDICAL_NOTICE_AND_DELETION.md §1.1). Every sentence lives here so a
 * lawyer's edit is one change. NEEDS LEGAL REVIEW before release: a notice sets expectations; whether it limits
 * liability depends on the terms of service and local law.
 */

/** Shown in the footer of every caregiver and therapist page, and in full during onboarding. */
export const MEDICAL_NOTICE_FULL: readonly string[] = [
  "AuXel is a support tool, not medical care. It does not diagnose, treat or prevent any condition, and it does not replace a doctor, BCBA, speech-language pathologist, therapist or other qualified professional.",
  "Check with a qualified professional before relying on anything in AuXel for your child's health, behaviour, communication or safety, including suggestions, the care plan, the assessment, progress numbers and therapist reviews.",
  "Decisions about your child's care stay with you and your child's professionals. AuXel and its makers are not responsible for decisions made using it.",
  "In an emergency, call 911 or your local emergency number.",
];

/** One line, for sign-up and other places with little room. */
export const MEDICAL_NOTICE_SHORT =
  "AuXel is a support tool, not medical or emergency care. Check with a qualified professional before relying on it for your child's health, behaviour, communication or safety.";

/** The onboarding acknowledgement. */
export const MEDICAL_NOTICE_ACKNOWLEDGEMENT =
  "I manage this child's data. I understand AuXel is not medical or emergency care, and that I should check with a qualified professional before relying on it.";

/** One line per clinical-adjacent component, shown with that component. */
export const COMPONENT_NOTICES = {
  guidance:
    "Suggestions and your plan are ideas to discuss with your child's BCBA, therapist or doctor before you rely on them.",
  assessment:
    "This assessment helps set up the tablet. It is not a diagnosis; ask a qualified professional what the results mean for your child.",
  progress: "These numbers show what was recorded. Talk with your child's professionals before drawing conclusions from them.",
  visitPacket: "A summary to bring to your child's professionals. They, not AuXel, interpret it.",
  therapistReview:
    "A therapist's review is their professional view. Talk it through with them before changing your child's care.",
  outcomeReports: "Your reports help you and your child's professionals see what's working. They are not a clinical measure.",
} as const;

export type ComponentNotice = keyof typeof COMPONENT_NOTICES;
