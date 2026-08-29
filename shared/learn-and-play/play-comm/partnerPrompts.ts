/**
 * Static, non-directive partner prompts for Partner Mirror idle state.
 * When a child selects an approved functional-support response, the UI must
 * show only that plan's `partnerResponse` — never these prompts, never a
 * newly invented behavioral intervention.
 */

export const PARTNER_PROMPT_BLOCKLIST = [
  "ask them to say",
  "eye contact",
  "require",
  "make them",
  "prompt for speech",
] as const;

export const STATIC_PARTNER_PROMPTS = [
  "Wait without adding words.",
  "Notice what they already shared.",
  "Offer another choice if they want one.",
  "Stay nearby.",
  "Follow the plan wording when a support cell is active.",
] as const;

export interface PartnerMirrorPlanResponse {
  id: string;
  partnerResponse: string;
}

export interface PartnerMirrorPlan {
  context?: string;
  approvedResponses: readonly PartnerMirrorPlanResponse[];
}

export interface PartnerMirrorEvent {
  responseId: string;
  contextId?: string | null;
}

export type PartnerMirrorCopy =
  | { kind: "plan"; text: string }
  | { kind: "idle"; prompts: readonly string[] };

export function promptContainsBlockedLanguage(text: string): boolean {
  const lower = text.toLowerCase();
  return PARTNER_PROMPT_BLOCKLIST.some((phrase) => lower.includes(phrase));
}

export function findMatchingPlanResponse(
  plans: readonly PartnerMirrorPlan[],
  event: PartnerMirrorEvent,
): PartnerMirrorPlanResponse | undefined {
  const contextPlans = event.contextId
    ? plans.filter((plan) => plan.context === event.contextId)
    : [];
  const ordered = contextPlans.length > 0 ? [...contextPlans, ...plans] : [...plans];
  for (const plan of ordered) {
    const match = plan.approvedResponses.find((row) => row.id === event.responseId);
    if (match) return match;
  }
  return undefined;
}

/**
 * PLAN_DRIVES_PARTNER_RESPONSE: a matching approved response yields only that
 * string. No plan match → idle static prompts. Never invents interventions.
 */
export function resolvePartnerMirrorCopy(
  event: PartnerMirrorEvent | null | undefined,
  plans: readonly PartnerMirrorPlan[] = [],
): PartnerMirrorCopy {
  if (event) {
    const match = findMatchingPlanResponse(plans, event);
    if (match) return { kind: "plan", text: match.partnerResponse };
  }
  return { kind: "idle", prompts: STATIC_PARTNER_PROMPTS };
}
