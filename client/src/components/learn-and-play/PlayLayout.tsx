import { useEffect, type ReactNode } from "react";
import { Link } from "wouter";
import { StarJarWidget } from "./StarJarWidget";
import { PlayCommShell } from "./play-comm/PlayCommShell";
import { useActiveChild } from "@/hooks/use-active-child";
import { useAuth } from "@/hooks/use-auth";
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
 */
export function PlayLayout({
  children,
  currentStars = 0,
  nextMilestone = 150,
}: PlayLayoutProps) {
  const { activeChildId, setActiveChildId } = useActiveChild();
  const { children: profiles } = useAuth();

  useEffect(() => {
    if (activeChildId == null) return;
    // Session marker reset on child switch (shared-device isolation).
    try {
      sessionStorage.setItem(`auxel_lap_v1:${activeChildId}:session`, String(Date.now()));
    } catch {
      /* ignore */
    }
  }, [activeChildId]);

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
        <PlayCommShell>{children}</PlayCommShell>
      </main>
    </div>
  );
}
