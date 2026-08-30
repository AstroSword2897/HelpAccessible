/**
 * Analytics / UI event family name — never call this tray "corrections",
 * "fixes", or "improvements".
 *
 * Structural plan types are duck-typed so this module does not depend on
 * functionalSupport/. Callers must pass only an established plan (tablet via
 * useFunctionalSupportPlan.activePlan; GET /api/play-comm/aac/expansions already
 * filters item.established in registerPlayCommRoutes).
 */
export const HELP_ME_SAY_MORE_EVENT_PREFIX = "help_me_say_more" as const;

/** Every analytics event for this tray starts with this prefix. */
export const HELP_ME_SAY_MORE_ANALYTICS_PREFIX = "help_me_say_more_" as const;

export const HELP_ME_SAY_MORE_EVENTS = {
  /** Chips rendered for the child. */
  shown: "help_me_say_more_shown",
  /** First tap — an unconfirmed system_suggestion is offered. */
  offered: "help_me_say_more_offered",
  /** Second explicit tap — the suggestion is confirmed. */
  confirmed: "help_me_say_more_confirmed",
} as const;

export type HelpMeSayMoreEventName =
  (typeof HELP_ME_SAY_MORE_EVENTS)[keyof typeof HELP_ME_SAY_MORE_EVENTS];

export interface HelpMeSayMoreSuggestion {
  id: string;
  text: string;
  /** When true, originated from an active functional-support plan. */
  fromFunctionalSupport: boolean;
}

/** Minimal plan response shape used for suggestion text (duck-typed). */
export interface HelpMeSayMorePlanResponse {
  id: string;
  label: string;
  priority: "primary" | "secondary";
}

/** Minimal plan shape — compatible with FunctionalSupportPlan when that lands. */
export interface HelpMeSayMorePlan {
  approvedResponses: HelpMeSayMorePlanResponse[];
}

export interface HelpMeSayMoreInput {
  /** Current segment text (e.g. spoken "Dog"). */
  segmentText: string;
  /** Opaque context id/token; presence gates plan-backed suggestions. */
  activeSupportContext?: string;
  plan?: HelpMeSayMorePlan;
  /** Optional static phrase expansions when no plan context. */
  phraseExpansions?: string[];
  maxSuggestions?: number;
}

const MAX_DEFAULT = 3;

/**
 * Offers optional communication paths. Does not rank longer/more grammatical
 * options as better. When a functional-support context + plan is active,
 * prioritizes plan-approved responses over language expansion.
 */
export function buildHelpMeSayMoreSuggestions(input: HelpMeSayMoreInput): HelpMeSayMoreSuggestion[] {
  const max = Math.min(Math.max(1, input.maxSuggestions ?? MAX_DEFAULT), MAX_DEFAULT);
  const out: HelpMeSayMoreSuggestion[] = [];

  if (input.activeSupportContext && input.plan) {
    const planResponses = [...input.plan.approvedResponses].sort((a, b) => {
      if (a.priority === b.priority) return a.label.localeCompare(b.label);
      return a.priority === "primary" ? -1 : 1;
    });
    for (const response of planResponses) {
      if (out.length >= max) break;
      out.push({
        id: `help_me_say_more:plan:${response.id}`,
        text: response.label,
        fromFunctionalSupport: true,
      });
    }
    // FUNCTIONAL_RESPONSE_REQUIRES_NO_EXPANSION: never pad with language expansions.
    return out;
  }

  if (out.length < max) {
    const expansions =
      input.phraseExpansions?.length
        ? input.phraseExpansions
        : defaultPhraseExpansions(input.segmentText);
    for (let i = 0; i < expansions.length && out.length < max; i++) {
      const text = expansions[i]!;
      out.push({
        id: `help_me_say_more:phrase:${i}:${hashShort(text)}`,
        text,
        fromFunctionalSupport: false,
      });
    }
  }

  return out;
}

function defaultPhraseExpansions(segmentText: string): string[] {
  const t = segmentText.trim();
  if (!t) return [];
  return [`I want to show you my ${t.toLowerCase()}`, `I want to tell you about my ${t.toLowerCase()}`, t];
}

function hashShort(text: string): string {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return Math.abs(h).toString(36).slice(0, 8);
}
