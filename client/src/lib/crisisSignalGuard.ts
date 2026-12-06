/**
 * SAF-02: decides what a press of the child's safety tile does.
 *
 * The cooldown starts only when the server has CONFIRMED an alert. No copy ever claims that a grown-up was notified
 * or that help is coming, confirmed or not: delivery can fail and a sent notification is not a read one (P0-4).
 */
import { CHILD_CRISIS_COPY } from "@shared/crisis/childCrisisCopy";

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
  /** Receives the technical reason for a failed send; the child is only ever told "Please try again." */
  onError?: (err: unknown) => void;
};

/** What the child is told: only what the system knows (owner decision P0-4, docs/crisis/CRISIS_BANNER_V1.md). */
export const CRISIS_COPY = CHILD_CRISIS_COPY;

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
    // "Failed to fetch" or "Child not found." means nothing to a child; the reason goes to onError instead.
    deps.onError?.(err);
    deps.notify(CRISIS_COPY.failedTitle, CRISIS_COPY.failed);
  }
  return decision;
}
