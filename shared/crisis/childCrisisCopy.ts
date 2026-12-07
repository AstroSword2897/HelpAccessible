/**
 * What the child is told after a safety-tile press: only what the system knows (owner decision P0-4,
 * docs/crisis/CRISIS_BANNER_V1.md). One copy for the tablet (client/src/lib/crisisSignalGuard.ts) and the server's
 * SOS and child-signal routes (server/registerPhase4Routes.ts), so the child never sees two wordings for one state.
 */
export const CHILD_CRISIS_COPY = Object.freeze({
  sentTitle: "Message sent",
  recorded: "Your message was recorded for your grown-up.",
  alreadyRecorded: "Your message is already recorded for your grown-up.",
  sendingTitle: "Still sending",
  sending: "Your message is still being sent.",
  failedTitle: "Could not send message",
  failed: "Please try again.",
} as const);
