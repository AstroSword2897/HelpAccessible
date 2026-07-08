import type { CrisisSeverity, CrisisTriggerType } from "../schema";

export function crisisEventTitle(triggerType: CrisisTriggerType, severity: CrisisSeverity): string {
  switch (triggerType) {
    case "caregiver_sos":
      return severity === "critical" ? "Caregiver SOS — critical" : "Caregiver SOS";
    case "pattern_threshold":
      return severity === "critical"
        ? "Persistent high-risk patterns"
        : severity === "urgent"
          ? "Escalating behavioral patterns"
          : "Behavior pattern alert";
    case "recommendation_neglect":
      return severity === "critical"
        ? "Critical care plan neglect"
        : severity === "urgent"
          ? "Urgent: recommendations not followed"
          : "Recommendations need attention";
    case "child_safety_signal":
      return severity === "critical" ? "Child safety signal — critical" : "Child safety signal";
    default:
      return "Crisis alert";
  }
}

export function crisisEventDescription(
  triggerType: CrisisTriggerType,
  payload: Record<string, unknown>,
): string {
  switch (triggerType) {
    case "caregiver_sos": {
      const note = payload.note;
      return typeof note === "string" && note.trim()
        ? `Caregiver requested help: ${note.trim()}`
        : "Caregiver requested immediate support via SOS.";
    }
    case "pattern_threshold": {
      const ids = Array.isArray(payload.patternIds) ? payload.patternIds.join(", ") : "unknown";
      return `Action-level patterns detected across consecutive review windows: ${ids}.`;
    }
    case "recommendation_neglect": {
      const days = payload.daysSinceRecommended;
      const ids = Array.isArray(payload.interventionIds) ? payload.interventionIds.join(", ") : "";
      return `Recommended interventions (${ids}) have had no logged completions for ${days ?? "?"} day(s).`;
    }
    case "child_safety_signal": {
      const label = typeof payload.tileLabel === "string" ? payload.tileLabel : "Safety concern";
      const boardId = typeof payload.boardId === "string" ? payload.boardId : "unknown board";
      return `Child used a safety tile on ${boardId}: ${label}. Review immediately.`;
    }
    default:
      return "Review the crisis event details in the dashboard.";
  }
}
