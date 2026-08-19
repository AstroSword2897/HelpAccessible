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
