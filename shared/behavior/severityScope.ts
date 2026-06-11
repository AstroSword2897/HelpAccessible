import type { AnalyticsConfig } from "./analytics/config";
import type { BehaviorEventSeverity, Familiarity, AnalysisPeriod } from "../schema";
import { normalizeTag } from "./normalize";

/** Tags that elevate a medium-severity episode into intensity scope for recovery/regulation. */
export const INTENSITY_CONTEXT_TAGS = [
  "meltdown",
  "crisis",
  "dysregulation",
  "aggression",
  "safety",
  "elopement",
] as const;

export type EventSeverityContext = {
  severity: BehaviorEventSeverity;
  contextTags?: string[];
  settingFamiliarity?: Familiarity;
  analysisPeriod?: AnalysisPeriod;
};

export type SeverityScope =
  | { kind: "correlation"; config: AnalyticsConfig }
  | { kind: "intensity_episode" }
  | { kind: "high_severity_only" };

function normalizedTags(tags: string[] | undefined): string[] {
  return (tags ?? []).map((t) => normalizeTag(t)).filter(Boolean);
}

function hasIntensityContext(event: EventSeverityContext): boolean {
  const tags = normalizedTags(event.contextTags);
  return INTENSITY_CONTEXT_TAGS.some((needle) => tags.includes(needle));
}

function isNovelSetting(event: EventSeverityContext): boolean {
  return event.settingFamiliarity === "novel";
}

/**
 * Context-scoped severity eligibility — not a flat numeric rank.
 * Correlation scope: config min severity OR intensity tags OR novel medium+ episodes.
 * Intensity scope: high label OR intensity context tags (recovery/regulation patterns).
 */
export function eventInSeverityScope(event: EventSeverityContext, scope: SeverityScope): boolean {
  switch (scope.kind) {
    case "correlation": {
      const min = scope.config.minCorrelationSeverity;
      if (event.severity === "high") return true;
      if (event.severity === "low") return hasIntensityContext(event);
      if (event.severity === "medium") {
        return min === "medium" || min === "low" || hasIntensityContext(event) || isNovelSetting(event);
      }
      return false;
    }
    case "intensity_episode":
      return event.severity === "high" || hasIntensityContext(event);
    case "high_severity_only":
      return event.severity === "high";
    default:
      return false;
  }
}

export function behaviorEventInScope(
  event: Pick<
    import("../schema").BehaviorEvent,
    "severity" | "contextTags" | "settingFamiliarity" | "analysisPeriod"
  >,
  scope: SeverityScope,
): boolean {
  return eventInSeverityScope(
    {
      severity: event.severity,
      contextTags: event.contextTags,
      settingFamiliarity: event.settingFamiliarity,
      analysisPeriod: event.analysisPeriod,
    },
    scope,
  );
}
