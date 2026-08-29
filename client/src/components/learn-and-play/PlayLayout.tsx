import { type CSSProperties, type ReactNode } from "react";
import { Link } from "wouter";
import { StarJarWidget } from "./StarJarWidget";
import { PlayCommShell } from "./play-comm/PlayCommShell";
import { NeutralStopOptions } from "./play-comm/NeutralStopOptions";
import { SupportGridTakeover } from "./play-comm/SupportGridTakeover";
import { useActiveChild } from "@/hooks/use-active-child";
import { useAuth } from "@/hooks/use-auth";
import { usePlayCommChrome } from "@/hooks/learn-and-play/usePlayCommChrome";
import { isLearnAndPlayUiEnabled } from "@/lib/learn-and-play/featureFlag";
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
  const chrome = usePlayCommChrome({
    childId: activeChildId,
    enabled: lapEnabled,
    composeOpenDefault: false,
    handleStopLocally: true,
  });

  return (
    <div
      className="lap-play-layout min-h-screen bg-slate-950 text-slate-50"
      style={chrome.quiet.cssVars as CSSProperties | undefined}
      data-quiet={chrome.quiet.active ? "1" : "0"}
      data-talk-access={chrome.presentation.talkAccess ? "1" : "0"}
      data-compose-access={chrome.presentation.composeAccess ? "1" : "0"}
      data-nonessential-audio={chrome.presentation.nonessentialAudio}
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
            quietModeDelta={chrome.quiet.delta}
            quietModeControl={
              <button
                type="button"
                className="play-comm-compose-toggle"
                data-testid="play-comm-compose-toggle"
                aria-pressed={chrome.composeOpen}
                onClick={() => chrome.setComposeOpen((open) => !open)}
              >
                {chrome.composeOpen ? "Hide message" : "Compose"}
              </button>
            }
            composeSlot={chrome.composeSlot}
            helpMeSayMoreSlot={chrome.helpMeSayMoreSlot}
            onFastSupportAction={chrome.onFastSupportAction}
            onRepairAction={chrome.onRepairAction}
            onMoreWords={chrome.onMoreWords}
            liveMessage={chrome.liveMessage}
            supportTakeover={
              chrome.showNeutralStop ? (
                <NeutralStopOptions visible onChoose={chrome.onNeutralStopChoose} />
              ) : chrome.supportPlan?.activePlan ? (
                <SupportGridTakeover
                  plan={chrome.supportPlan.activePlan}
                  onSelect={(response) => chrome.onSupportGridSelect(response.id, response.label)}
                  onClose={chrome.supportPlan.clearContext}
                />
              ) : undefined
            }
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
