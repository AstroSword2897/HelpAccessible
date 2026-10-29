import { getAacBoard } from "@shared/communicationBoards";
import type { SessionLog, TabletEvent, TabletEventType } from "@shared/schema";

export type ActivityFamily = "all" | "talk" | "learn" | "play";

export type SessionLogDescription = {
  title: string;
  subtitle: string | null;
};

export type TabletEventDescription = {
  label: string;
  description: string;
};

const SESSION_EVENT_LABELS: Record<string, string> = {
  communication: "Said something on Talk",
  prompt_started: "Started a Learn lesson",
  prompt_response: "Answered a Learn question",
  prompt_completed: "Finished Learn practice",
  prompt_shown: "Saw a Learn prompt",
  game_started: "Started a Play activity",
  game_completed: "Finished a Play activity",
  game_response: "Answered a Play round",
};

export function sessionEventFamily(eventType: string): Exclude<ActivityFamily, "all"> | "other" {
  if (eventType === "communication") return "talk";
  if (eventType.includes("prompt")) return "learn";
  if (eventType.includes("game")) return "play";
  return "other";
}

export function matchesActivityFamily(eventType: string, family: ActivityFamily): boolean {
  if (family === "all") return true;
  return sessionEventFamily(eventType) === family;
}

export function labelForSessionEventType(eventType: string): string {
  const known = SESSION_EVENT_LABELS[eventType];
  if (known) return known;
  if (eventType.includes("prompt")) return "Learn activity";
  if (eventType.includes("game")) return "Play activity";
  return eventType.replace(/_/g, " ");
}

export function describeSessionLog(
  log: Pick<SessionLog, "eventType" | "details"> & { payload?: Record<string, unknown> | null },
): SessionLogDescription {
  const title = labelForSessionEventType(log.eventType);
  const payload = log.payload;
  if (payload && typeof payload === "object") {
    const text = typeof payload.text === "string" ? payload.text : undefined;
    const promptText = typeof payload.promptText === "string" ? payload.promptText : undefined;
    const selectedAnswer = typeof payload.selectedAnswer === "string" ? payload.selectedAnswer : undefined;
    const label = typeof payload.label === "string" ? payload.label : undefined;
    const boardId = typeof payload.boardId === "string" ? payload.boardId : undefined;
    if (promptText && selectedAnswer) {
      return { title, subtitle: `${promptText} → ${selectedAnswer}` };
    }
    if (promptText) return { title, subtitle: promptText };
    if (label && text) return { title, subtitle: `${label}: ${text}` };
    if (text) return { title, subtitle: text };
    if (label) return { title, subtitle: label };
    if (boardId && text) return { title, subtitle: `${boardId}: ${text}` };
  }
  const details = log.details?.trim() ?? "";
  if (!details) return { title, subtitle: null };
  if (details.toLowerCase() === title.toLowerCase()) return { title, subtitle: null };
  return { title, subtitle: details };
}

export function formatResponseTime(ms: number | null | undefined): string | null {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1000) return `${Math.round(ms)}ms to respond`;
  const seconds = ms / 1000;
  const rounded = seconds >= 10 ? seconds.toFixed(0) : seconds.toFixed(1);
  return `${rounded}s to respond`;
}

export function labelForOutcome(isCorrect: boolean | null | undefined): string {
  if (isCorrect === true) return "Got it right";
  if (isCorrect === false) return "Needs more practice";
  return "No score";
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function tabletModeLabel(mode: string | undefined): string {
  if (mode === "communicate" || mode === "talk") return "Talk";
  if (mode === "prompts" || mode === "learn") return "Learn";
  if (mode === "game" || mode === "play") return "Play";
  return mode ? mode.replace(/_/g, " ") : "another mode";
}

const TABLET_EVENT_LABELS: Record<TabletEventType, string> = {
  communication_tap: "Talk board tap",
  mode_switch: "Switched tablet mode",
  prompt_started: "Started Learn",
  prompt_answered: "Answered Learn",
  prompt_completed: "Finished Learn",
  game_started: "Started Play",
  game_completed: "Finished Play",
  voice_playback_requested: "Played speech",
  regulation_enter_requested: "Entered calm mode",
  regulation_exit_requested: "Left calm mode",
  asl_opened: "Opened ASL",
  break_requested: "Asked for a break",
  stop_requested: "Asked to stop",
  help_requested: "Asked for help",
  simpler_activity_requested: "Asked for simpler",
  different_activity_requested: "Asked for something different",
  repeat_requested: "Asked to repeat",
  more_time_requested: "Asked for more time",
  distress_reported: "Said they were upset or hurting",
};

export function labelForTabletEventType(eventType: TabletEventType | string): string {
  return TABLET_EVENT_LABELS[eventType as TabletEventType] ?? eventType.replace(/_/g, " ");
}

export function formatTabletEvent(
  event: Pick<TabletEvent, "eventType" | "payload">,
): TabletEventDescription {
  const label = labelForTabletEventType(event.eventType);
  const payload = (event.payload ?? {}) as Record<string, unknown>;

  if (event.eventType === "communication_tap") {
    const boardId = asString(payload.boardId);
    const text = asString(payload.text);
    const intent = asString(payload.intent);
    const kind = asString(payload.kind);
    const boardTitle = boardId ? getAacBoard(boardId)?.title ?? boardId : undefined;
    const parts: string[] = [];
    if (boardTitle) parts.push(boardTitle);
    else if (intent) parts.push("Core Talk");
    if (text) parts.push(`“${text}”`);
    if (kind && kind !== "phrase") parts.push(`(${kind.replace(/-/g, " ")})`);
    return {
      label,
      description: parts.length > 0 ? parts.join(" · ") : "Communication on the Talk board",
    };
  }

  if (event.eventType === "mode_switch") {
    const mode = asString(payload.mode);
    return { label, description: `Switched to ${tabletModeLabel(mode)}` };
  }

  if (event.eventType === "prompt_started") {
    const promptText = asString(payload.promptText);
    return {
      label,
      description: promptText ? `Lesson: ${promptText}` : "Started a Learn lesson",
    };
  }

  if (event.eventType === "prompt_answered" || event.eventType === "prompt_completed") {
    const promptText = asString(payload.promptText);
    return {
      label,
      description: promptText ? promptText : "Learn practice update",
    };
  }

  if (event.eventType === "game_started" || event.eventType === "game_completed") {
    const domain = asString(payload.domain) ?? asString(payload.label);
    return {
      label,
      description: domain ? `Play: ${domain}` : "Play activity on the tablet",
    };
  }

  if (event.eventType === "voice_playback_requested") {
    return { label, description: "The tablet spoke a phrase aloud" };
  }

  if (event.eventType === "regulation_enter_requested") {
    return { label, description: "Opened calm / regulation mode" };
  }

  if (event.eventType === "regulation_exit_requested") {
    return { label, description: "Returned from calm / regulation mode" };
  }

  if (event.eventType === "asl_opened") {
    return { label, description: "Opened the ASL board" };
  }

  return { label, description: label };
}

/** V1-3 §7: what the child asked for with a support word, in words for the caregiver. */
const SUPPORT_REQUEST_COPY: Readonly<Record<string, string>> = {
  help_requested: "Asked for help",
  break_requested: "Asked for a break",
  stop_requested: "Said stop",
  more_time_requested: "Asked for more time",
  // 2026-10-28: a distress tile or pain message on the board; the caregiver sees it with the support requests.
  distress_reported: "Said they were upset or hurting",
};

const SUPPORT_REQUEST_WINDOW_MS = 24 * 60 * 60 * 1000;

/** The child's support requests in the last 24 hours, newest first (Overview "From the tablet"). */
export function recentSupportRequests(
  events: ReadonlyArray<{ eventType: string; occurredAt: string | Date }>,
  now: Date = new Date(),
): { label: string; at: Date }[] {
  return events
    .filter((e) => e.eventType in SUPPORT_REQUEST_COPY)
    .map((e) => ({ label: SUPPORT_REQUEST_COPY[e.eventType], at: new Date(e.occurredAt) }))
    .filter(({ at }) => now.getTime() - at.getTime() <= SUPPORT_REQUEST_WINDOW_MS && at.getTime() <= now.getTime())
    .sort((a, b) => b.at.getTime() - a.at.getTime());
}

// Child Progress page (owner decision 2026-10-27): plain sentences comparing this week with last week. Weeks are the
// outcome endpoint's own (`weekStart` inclusive, `weekEnd` exclusive, calendar days), so every page agrees.
// The newest week ends at the moment of the request, so its `weekEnd` is today: today belongs to that week
// (2026-10-28: today's taps, requests and hard moments were all left out).

export type ProgressWeek = { weekStart: string; weekEnd: string };

/** Totals per week: each item lands in the week its calendar day (UTC, as the server buckets) falls in. */
export function countByWeek<T>(
  items: readonly T[],
  weeks: readonly ProgressWeek[],
  dayOf: (item: T) => string | Date,
  amountOf: (item: T) => number = () => 1,
): number[] {
  const totals = weeks.map(() => 0);
  for (const item of items) {
    const raw = dayOf(item);
    const day = typeof raw === "string" && raw.length === 10 ? raw : new Date(raw).toISOString().slice(0, 10);
    const index = weeks.findIndex(
      (w, i) => day >= w.weekStart && (day < w.weekEnd || (i === weeks.length - 1 && day === w.weekEnd)),
    );
    if (index >= 0) totals[index] += amountOf(item);
  }
  return totals;
}

const times = (n: number) => `${n} ${n === 1 ? "time" : "times"}`;

/** ", up from 21 last week." / ". Last week there were none." */
function againstLastWeek(thisWeek: number, lastWeek: number): string {
  if (lastWeek === 0) return ". Last week there were none.";
  if (thisWeek === lastWeek) return ", the same as last week.";
  return `, ${thisWeek > lastWeek ? "up" : "down"} from ${lastWeek} last week.`;
}

export function talkSentence(name: string, thisWeek: number, lastWeek: number): string {
  if (thisWeek === 0 && lastWeek === 0) return `${name} hasn't used Talk in the last two weeks.`;
  return `${name} used Talk ${times(thisWeek)} this week${againstLastWeek(thisWeek, lastWeek)}`;
}

export function hardMomentsSentence(thisWeek: number, lastWeek: number, highThisWeek: number): string {
  if (thisWeek === 0 && lastWeek === 0) return "You haven't logged any hard moments in the last two weeks.";
  const moments = `${thisWeek} hard ${thisWeek === 1 ? "moment" : "moments"}`;
  const high =
    highThisWeek > 0 ? ` ${highThisWeek} of them ${highThisWeek === 1 ? "was" : "were"} high intensity.` : "";
  return `You logged ${moments} this week${againstLastWeek(thisWeek, lastWeek)}${high}`;
}

/** Hard moments the child reported on the board (distress tiles, pain messages), this week against last. */
export function tabletHardMomentsSentence(name: string, thisWeek: number, lastWeek: number): string {
  if (thisWeek === 0 && lastWeek === 0) return `On the tablet, ${name} hasn't said they were upset or hurting in the last two weeks.`;
  return `On the tablet, ${name} said they were upset or hurting ${times(thisWeek)} this week${againstLastWeek(thisWeek, lastWeek)}`;
}

export function calmBreakSentence(name: string, thisWeek: number, lastWeek: number): string {
  if (thisWeek === 0 && lastWeek === 0) return `${name} hasn't used the calm break in the last two weeks.`;
  return `${name} used the calm break ${times(thisWeek)} this week${againstLastWeek(thisWeek, lastWeek)}`;
}

const SUPPORT_REQUEST_VERB: Readonly<Record<string, string>> = {
  help_requested: "asked for help",
  break_requested: "asked for a break",
  more_time_requested: "asked for more time",
  stop_requested: "said stop",
};

export const SUPPORT_REQUEST_TYPES = Object.keys(SUPPORT_REQUEST_VERB);

/** This week's support requests, each kind with its count, most first. */
export function supportSentence(name: string, countsThisWeek: Readonly<Record<string, number>>): string {
  const parts = SUPPORT_REQUEST_TYPES.map((type) => ({ type, n: countsThisWeek[type] ?? 0 }))
    .filter((p) => p.n > 0)
    .sort((a, b) => b.n - a.n)
    .map((p) => `${SUPPORT_REQUEST_VERB[p.type]} ${times(p.n)}`);
  if (parts.length === 0) return `This week ${name} didn't ask for help, a break, or more time on the tablet.`;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
  return `This week ${name} ${list}.`;
}
