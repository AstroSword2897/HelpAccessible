import { useEffect } from "react";
import { useAuth } from "@/hooks/use-auth";
import { getVoiceTelemetryQueue } from "@/lib/voiceTelemetryQueue";

/**
 * Tells the voice telemetry queue which account is signed in, so queued events are only ever sent by
 * the account that queued them (see voiceTelemetryQueue.ts). Until the session is known the queue
 * stays paused; a different account deletes the previous account's queued events.
 */
export function useVoiceTelemetryOwner(): void {
  const { user, isLoading } = useAuth();
  const owner = user ? String(user.id) : null;
  useEffect(() => {
    if (isLoading) return;
    void getVoiceTelemetryQueue().setOwner(owner);
  }, [owner, isLoading]);
}

/** Mount once at the app root. */
export function VoiceTelemetryOwnerSync(): null {
  useVoiceTelemetryOwner();
  return null;
}
