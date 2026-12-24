import { unansweredAdaptiveDomains } from "@shared/adaptive/unansweredDomains";

/** ADP-2 §3.2: tells the caregiver which questionnaire areas are still to answer; the app does not use them yet. */
export function UnansweredDomainsNote({ domainScores }: { domainScores: Readonly<Record<string, unknown>> | null | undefined }) {
  const unanswered = unansweredAdaptiveDomains(domainScores);
  if (unanswered.length === 0) return null;
  return (
    <p role="note" className="type-support max-w-prose rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
      Not answered yet: {unanswered.map((item) => item.label).join(", ")}. The app does not use these areas until they
      are answered.
    </p>
  );
}
