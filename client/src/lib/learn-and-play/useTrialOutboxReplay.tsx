import { useEffect } from "react";
import { isLearnAndPlayUiEnabled } from "./featureFlag";
import { replayOutbox } from "./offlineQueue";

/**
 * Sends queued Learn & Play trials (S5-3): once at start, when the network comes back, and when the
 * page becomes visible. replayOutbox is single-flight, so overlapping triggers are harmless.
 */
export function useTrialOutboxReplay(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const replay = () => {
      void replayOutbox().catch(() => undefined);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") replay();
    };
    replay();
    window.addEventListener("online", replay);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("online", replay);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled]);
}

/** Mounted once at the app root; does nothing while the Learn & Play UI is off. */
export function LearnAndPlayOutboxReplay(): null {
  useTrialOutboxReplay(isLearnAndPlayUiEnabled());
  return null;
}
