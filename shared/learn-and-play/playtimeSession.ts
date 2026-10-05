/**
 * Playtime session lifecycle (AU-PLAY-01). Pure, explicit-transition-table state machine —
 * mirrors the philosophy of shared/adaptive/landscapes.ts's declared transitionRules (reject
 * anything not enumerated) rather than scattered guard functions, since "must prevent
 * impossible transitions" over a named 7-state/5-operation cycle needs a lookup, not guards
 * that could silently miss a case.
 */

export const PLAYTIME_SESSION_STATES = [
  "LOCKED",
  "AVAILABLE",
  "STARTING",
  "ACTIVE",
  "ENDING",
  "COMPLETED",
] as const;
export type PlaytimeSessionState = (typeof PLAYTIME_SESSION_STATES)[number];

export const PLAYTIME_SESSION_EVENTS = [
  "recheck_availability",
  "start",
  "activate",
  "completion",
  "abandonment",
  "timeout",
  "predictable_ending",
  "finalize",
  "close",
  "flag_disabled",
] as const;
export type PlaytimeSessionEvent = (typeof PLAYTIME_SESSION_EVENTS)[number];

/** The four distinct reasons a session can move ACTIVE (or STARTING) -> ENDING. Recorded
 *  alongside the FSM state (not encoded in it) so downstream audits can tell them apart. */
export type PlaytimeSessionEndReason =
  | "completion"
  | "abandonment"
  | "timeout"
  | "predictable_ending"
  | "flag_disabled";

const ACTIVE_END_EVENTS: readonly PlaytimeSessionEvent[] = [
  "completion",
  "abandonment",
  "timeout",
  "predictable_ending",
];

/** state -> event -> next state. Anything absent is an impossible transition, by construction. */
const TRANSITIONS: Record<PlaytimeSessionState, Partial<Record<PlaytimeSessionEvent, PlaytimeSessionState>>> = {
  LOCKED: {
    recheck_availability: "AVAILABLE",
    flag_disabled: "LOCKED",
  },
  AVAILABLE: {
    start: "STARTING",
    flag_disabled: "LOCKED",
  },
  STARTING: {
    activate: "ACTIVE",
    // A session that never activates must still be leavable and still capped by the caregiver's
    // time limit; "completion" stays ACTIVE-only (nothing was played yet).
    abandonment: "ENDING",
    timeout: "ENDING",
    predictable_ending: "ENDING",
    flag_disabled: "LOCKED",
  },
  ACTIVE: {
    completion: "ENDING",
    abandonment: "ENDING",
    timeout: "ENDING",
    predictable_ending: "ENDING",
    flag_disabled: "LOCKED",
  },
  ENDING: {
    finalize: "COMPLETED",
    flag_disabled: "LOCKED",
  },
  COMPLETED: {
    close: "LOCKED",
    flag_disabled: "LOCKED",
  },
};

export type PlaytimeSessionTransitionResult =
  | { ok: true; to: PlaytimeSessionState }
  | { ok: false };

/** Pure transition function. Rejects any (state, event) pair not explicitly enumerated above. */
export function applyPlaytimeSessionEvent(
  state: PlaytimeSessionState,
  event: PlaytimeSessionEvent,
): PlaytimeSessionTransitionResult {
  const to = TRANSITIONS[state]?.[event];
  if (to === undefined) return { ok: false };
  return { ok: true, to };
}

/** True for the 4 named triggers that end an active session (used to derive endReason). */
export function isActiveEndEvent(event: PlaytimeSessionEvent): event is PlaytimeSessionEndReason {
  return (ACTIVE_END_EVENTS as readonly string[]).includes(event);
}

/** No heartbeat within this window while STARTING/ACTIVE is treated as a timeout. */
export const PLAYTIME_HEARTBEAT_TIMEOUT_MS = 2 * 60 * 1000;
