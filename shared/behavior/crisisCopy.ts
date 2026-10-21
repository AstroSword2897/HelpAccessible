import type { CrisisSeverity, CrisisTriggerType } from "../schema";

/**
 * Crisis copy for caregivers (plan 2.5, docs/crisis/CRISIS_BANNER_V1.md): plain words, no internal ids, no
 * blame ("neglect"), and never a claim that AuXel predicts or monitors a crisis.
 */

/** Shown with every crisis alert (A-14, v1_intel §3): AuXel is not an emergency or monitoring service. */
export const CRISIS_EMERGENCY_LINE =
  "AuXel is not an emergency service. If anyone is in danger, call 911 or your local emergency number.";

export function crisisEventTitle(triggerType: CrisisTriggerType, severity: CrisisSeverity): string {
  switch (triggerType) {
    case "caregiver_sos":
      return severity === "critical" ? "SOS: urgent help requested" : "SOS: help requested";
    case "pattern_threshold":
      return severity === "critical"
        ? "Several hard patterns keep showing up"
        : severity === "urgent"
          ? "Hard moments are showing up more"
          : "A pattern worth a look";
    case "recommendation_neglect":
      return severity === "critical"
        ? "Care plan steps haven't been tried for a while"
        : severity === "urgent"
          ? "Some care plan steps haven't been started"
          : "A care plan step is waiting";
    case "child_safety_signal":
      return "Your child asked for help";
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
        ? `Help was requested: ${note.trim()}`
        : "Help was requested with the SOS button.";
    }
    case "pattern_threshold": {
      const count = Array.isArray(payload.patternIds) ? payload.patternIds.length : 0;
      const which = count === 1 ? "The same hard pattern" : count > 1 ? `The same ${count} hard patterns` : "Hard patterns";
      return `${which} showed up in your last two reviews. Look over the moments you logged, and talk with your BCBA.`;
    }
    case "recommendation_neglect": {
      const days = payload.daysSinceRecommended;
      const since = typeof days === "number" ? `for ${days} day${days === 1 ? "" : "s"}` : "for a while";
      return `Suggested steps haven't been marked done ${since}. If something is getting in the way, try a smaller first step or ask your BCBA.`;
    }
    case "child_safety_signal": {
      const label = typeof payload.tileLabel === "string" && payload.tileLabel.trim() ? payload.tileLabel.trim() : null;
      return label
        ? `Your child pressed "${label}" on their Talk board. Check on them now.`
        : "Your child pressed a safety button on their Talk board. Check on them now.";
    }
    default:
      return "Open AuXel to see what happened.";
  }
}
