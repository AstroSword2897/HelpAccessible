import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "wouter";
import { DEFAULT_FAST_SUPPORT_TRAY } from "@shared/learn-and-play/play-comm";
import { StarJarWidget } from "./StarJarWidget";
import { PlayCommShell } from "./play-comm/PlayCommShell";
import { QuietModeToggle } from "./play-comm/QuietModeToggle";
import { usePlayCommComposeSlots } from "./play-comm/usePlayCommComposeSlots";
import { useActiveChild } from "@/hooks/use-active-child";
import { useAuth } from "@/hooks/use-auth";
import { useAdaptiveUiContract } from "@/hooks/use-adaptive-state";
import { useQuietModeController } from "@/hooks/learn-and-play/useQuietModeController";
import { isLearnAndPlayUiEnabled } from "@/lib/learn-and-play/featureFlag";
import { dispatchFastSupport } from "@/lib/learn-and-play/play-comm/dispatchFastSupport";
import { mergeQuietModeWithAdaptive } from "@/lib/learn-and-play/play-comm/mergeQuietModeWithAdaptive";
import { getOrCreateLapSessionId } from "@/lib/learn-and-play/play-comm/sessionId";
import "@/components/learn-and-play/learn-and-play.css";

interface PlayLayoutProps {
  children: ReactNode;
  currentStars?: number;
  nextMilestone?: number;
}

/**
 * Learner shell with persistent StarJar and child switcher entry for shared iPads.
 * Quiet Mode is a client overlay (never emits SENSORY_OVERLOAD_DETECTED).
 * Composer / Core 40 / Fast Support are feature-gated via isLearnAndPlayUiEnabled().
 */
export function PlayLayout({
  children,
  currentStars = 0,
  nextMilestone = 150,
}: PlayLayoutProps) {
  const { activeChildId, setActiveChildId } = useActiveChild();
  const { children: profiles } = useAuth();
  const lapEnabled = isLearnAndPlayUiEnabled();
  const [sessionId, setSessionId] = useState("");
  const { data: uiContract } = useAdaptiveUiContract(activeChildId);
  const quiet = useQuietModeController(activeChildId, lapEnabled);

  useEffect(() => {
    if (activeChildId == null) {
      setSessionId("");
      return;
    }
    setSessionId(getOrCreateLapSessionId(activeChildId));
  }, [activeChildId]);

  const presentation = useMemo(
    () => mergeQuietModeWithAdaptive(quiet.delta, uiContract),
    [quiet.delta, uiContract],
  );

  const composeEnabled = lapEnabled && activeChildId != null && sessionId.length > 0 && presentation.composeAccess;
  const { composeSlot, core40Slot } = usePlayCommComposeSlots({
    childId: activeChildId != null ? String(activeChildId) : "",
    sessionId,
    enabled: composeEnabled,
    quietModeDelta: quiet.delta,
  });

  return (
    <div
      className="lap-play-layout min-h-screen bg-slate-950 text-slate-50"
      style={quiet.cssVars as CSSProperties | undefined}
      data-quiet={quiet.active ? "1" : "0"}
      data-talk-access={presentation.talkAccess ? "1" : "0"}
      data-compose-access={presentation.composeAccess ? "1" : "0"}
    >
      <header className="lap-play-layout__header flex items-center justify-between gap-3 p-3">
        <div className="flex items-center gap-3">
          <Link href="/dashboard" className="text-sm underline">
            Caregiver
          </Link>
          <label className="text-sm">
            Child{" "}
            <select
              aria-label="Switch child profile"
              value={activeChildId ?? ""}
              onChange={(e) => setActiveChildId(Number(e.target.value) || null)}
              className="rounded border border-slate-600 bg-slate-900 px-2 py-1"
            >
              {profiles.map((child) => (
                <option key={child.id} value={child.id}>
                  {child.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="fixed right-3 top-3 z-20">
          <StarJarWidget currentStars={currentStars} nextMilestone={nextMilestone} />
        </div>
      </header>
      <main className="p-4 pt-16">
        {lapEnabled ? (
          <PlayCommShell
            quietModeDelta={quiet.delta}
            quietModeControl={
              <QuietModeToggle active={quiet.active} onToggle={quiet.toggle} />
            }
            composeSlot={composeSlot}
            core40Slot={core40Slot}
            onFastSupportAction={(responseId) => {
              const item = DEFAULT_FAST_SUPPORT_TRAY.find((row) => row.id === responseId);
              if (!item || activeChildId == null || !sessionId) return;
              void dispatchFastSupport({
                item,
                childId: String(activeChildId),
                sessionId,
              });
            }}
          >
            {children}
          </PlayCommShell>
        ) : (
          children
        )}
      </main>
    </div>
  );
}
