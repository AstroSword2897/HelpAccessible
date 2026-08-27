import { useEffect, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { StarJarWidget } from "./StarJarWidget";
import { PlayCommShell } from "./play-comm/PlayCommShell";
import { usePlayCommComposeSlots } from "./play-comm/usePlayCommComposeSlots";
import { useActiveChild } from "@/hooks/use-active-child";
import { useAuth } from "@/hooks/use-auth";
import { isLearnAndPlayUiEnabled } from "@/lib/learn-and-play/featureFlag";
import { getOrCreateLapSessionId } from "@/lib/learn-and-play/play-comm/sessionId";
import "@/components/learn-and-play/learn-and-play.css";

interface PlayLayoutProps {
  children: ReactNode;
  currentStars?: number;
  nextMilestone?: number;
}

/**
 * Learner shell with persistent StarJar and child switcher entry for shared iPads.
 * Clears in-memory play markers when active child changes.
 * PlayCommShell wraps main content as sibling chrome (galaxy stays in children).
 * Composer / Core 40 draft UI is feature-gated via isLearnAndPlayUiEnabled().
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

  useEffect(() => {
    if (activeChildId == null) {
      setSessionId("");
      return;
    }
    setSessionId(getOrCreateLapSessionId(activeChildId));
  }, [activeChildId]);

  const composeEnabled = lapEnabled && activeChildId != null && sessionId.length > 0;
  const { composeSlot, core40Slot } = usePlayCommComposeSlots({
    childId: activeChildId != null ? String(activeChildId) : "",
    sessionId,
    enabled: composeEnabled,
  });

  return (
    <div className="lap-play-layout min-h-screen bg-slate-950 text-slate-50">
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
          <PlayCommShell composeSlot={composeSlot} core40Slot={core40Slot}>
            {children}
          </PlayCommShell>
        ) : (
          children
        )}
      </main>
    </div>
  );
}
