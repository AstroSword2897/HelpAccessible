/**
 * SAF-02: decides what a press of the child's safety tile does.
 *
 * The cooldown starts only when the server has CONFIRMED an alert, so the tablet never tells a child that a grown-up
 * was notified when the send failed or has not finished.
 */
export const CRISIS_SIGNAL_COOLDOWN_MS = 5000;

export type CrisisSignalState = {
  /** A send is in progress. */
  inFlight: boolean;
  /** When the server last confirmed an alert from this tablet; null if never (or only failures). */
  lastConfirmedAtMs: number | null;
};

export type CrisisSignalDecision = "send" | "sending" | "already_alerted";

export function crisisSignalDecision(state: CrisisSignalState, nowMs: number): CrisisSignalDecision {
  if (state.inFlight) return "sending";
  if (state.lastConfirmedAtMs != null && nowMs - state.lastConfirmedAtMs < CRISIS_SIGNAL_COOLDOWN_MS) {
    return "already_alerted";
  }
  return "send";
}

export type CrisisPressDeps = {
  /** Mutable holder for the guard state (a React ref in the tablet). */
  state: { current: CrisisSignalState };
  now: () => number;
  send: () => Promise<{ message?: string | null }>;
  notify: (title: string, description: string) => void;
};

/** What the child is told: only what the system knows (owner decision P0-4, docs/crisis/CRISIS_BANNER_V1.md). */
export const CRISIS_COPY = {
  sentTitle: "Message sent",
  recorded: "Your message was recorded for your grown-up.",
  alreadyRecorded: "Your message is already recorded for your grown-up.",
  sendingTitle: "Still sending",
  sending: "Your message is still being sent.",
  failedTitle: "Could not send message",
  failed: "Please try again.",
} as const;

/** One safety-tile press. Never says a grown-up was notified or that help is on the way: delivery can fail. */
export async function handleCrisisPress(deps: CrisisPressDeps): Promise<CrisisSignalDecision> {
  const decision = crisisSignalDecision(deps.state.current, deps.now());
  if (decision === "sending") {
    deps.notify(CRISIS_COPY.sendingTitle, CRISIS_COPY.sending);
    return decision;
  }
  if (decision === "already_alerted") {
    deps.notify(CRISIS_COPY.sentTitle, CRISIS_COPY.alreadyRecorded);
    return decision;
  }
  deps.state.current = { ...deps.state.current, inFlight: true };
  try {
    const result = await deps.send();
    deps.state.current = { inFlight: false, lastConfirmedAtMs: deps.now() };
    deps.notify(CRISIS_COPY.sentTitle, result.message ?? CRISIS_COPY.recorded);
  } catch (err) {
    // A failure records no confirmation, so the next press sends again.
    deps.state.current = { ...deps.state.current, inFlight: false };
    deps.notify(CRISIS_COPY.failedTitle, err instanceof Error ? err.message : CRISIS_COPY.failed);
  }
  return decision;
}
