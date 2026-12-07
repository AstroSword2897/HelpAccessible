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

/**
 * One safety-tile press. Messages describe only what the server confirmed; recording an alert does
 * not prove that a caregiver has read it or that help is already on the way.
 */
export async function handleCrisisPress(deps: CrisisPressDeps): Promise<CrisisSignalDecision> {
  const decision = crisisSignalDecision(deps.state.current, deps.now());
  if (decision === "sending") {
    deps.notify("Still sending", "Your alert is still being sent.");
    return decision;
  }
  if (decision === "already_alerted") {
    deps.notify("Message already sent", "Your message is already recorded for your grown-up.");
    return decision;
  }
  deps.state.current = { ...deps.state.current, inFlight: true };
  try {
    const result = await deps.send();
    deps.state.current = { inFlight: false, lastConfirmedAtMs: deps.now() };
    deps.notify("Message sent", result.message ?? "Your message was recorded for your grown-up.");
  } catch (err) {
    // A failure records no confirmation, so the next press sends again.
    deps.state.current = { ...deps.state.current, inFlight: false };
    deps.notify("Could not send alert", err instanceof Error ? err.message : "Please try again.");
  }
  return decision;
}
