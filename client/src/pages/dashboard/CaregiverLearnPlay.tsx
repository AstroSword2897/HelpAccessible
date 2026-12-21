import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  DOMAINS,
  DOMAIN_IDS,
  computeGR,
  exceedsMdc,
  nextTargetLevel,
  rollupDomainIndependentLevel,
  rollupDomainSupportedLevel,
  type ComplexityLevel,
} from "@shared/learn-and-play";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { MissionCard } from "@/components/learn-and-play/MissionCard";
import { AiConsentToggle } from "@/components/learn-and-play/AiConsentToggle";
import { WhyThisDrawer } from "@/components/learn-and-play/WhyThisDrawer";
import { PreValidationDisclaimer } from "@/components/learn-and-play/PreValidationDisclaimer";
import { PartnerMirror } from "@/components/learn-and-play/play-comm/PartnerMirror";
import { SaidWhatTheyMeantPanel } from "@/components/learn-and-play/play-comm/SaidWhatTheyMeantPanel";
import { useActiveChild } from "@/hooks/use-active-child";
import { useFunctionalSupportPlan } from "@/hooks/learn-and-play/useFunctionalSupportPlan";
import { useLatestFunctionalSupportEvents } from "@/hooks/learn-and-play/useLatestFunctionalSupportEvents";
import { useRecordPartnerResponse } from "@/hooks/learn-and-play/useRecordPartnerResponse";
import { useResolvedLapTheme } from "@/hooks/learn-and-play/useResolvedLapTheme";
import { ThemePreferenceToggle } from "@/components/learn-and-play/ThemePreferenceToggle";

export default function CaregiverLearnPlay() {
  const { activeChildId } = useActiveChild();
  const [, setLocation] = useLocation();
  const [whyOpen, setWhyOpen] = useState(false);
  const supportPlan = useFunctionalSupportPlan(activeChildId);
  const latestEvents = useLatestFunctionalSupportEvents(activeChildId);
  const recordPartner = useRecordPartnerResponse(activeChildId);
  const themeQuery = useResolvedLapTheme(activeChildId);

  const interestHookLabel =
    themeQuery.status === "ready" && themeQuery.data
      ? themeQuery.data.override === "auto" &&
        (themeQuery.data.source === "default" || themeQuery.data.source === "ia_affinity")
        ? "Playtime will choose"
        : themeQuery.data.themeLabel
      : themeQuery.status === "loading"
        ? "Loading theme…"
        : "Playtime will choose";

  const snaps = useMemo(() => [] as Array<{ domainId: (typeof DOMAIN_IDS)[number]; independentLevel: ComplexityLevel; supportedLevel: ComplexityLevel }>, []);

  const columns = useMemo(() => {
    const byMyself: string[] = [];
    const withHelp: string[] = [];
    const working: string[] = [];
    for (const domainId of DOMAIN_IDS) {
      const levels = snaps.filter((s) => s.domainId === domainId).map((s) => s.independentLevel);
      if (levels.length === 0) continue;
      const ind = rollupDomainIndependentLevel(levels);
      const label = DOMAINS[domainId].label;
      if (ind >= 4) byMyself.push(label);
      else if (ind >= 2) withHelp.push(label);
      else working.push(label);
    }
    return { byMyself, withHelp, working };
  }, [snaps]);

  const missions = useMemo(() => {
    return DOMAIN_IDS.slice(0, 3).map((domainId) => {
      const levels = snaps.filter((s) => s.domainId === domainId);
      const ind =
        levels.length > 0
          ? rollupDomainIndependentLevel(levels.map((s) => s.independentLevel))
          : (1 as ComplexityLevel);
      const sup =
        levels.length > 0
          ? rollupDomainSupportedLevel(levels.map((s) => s.supportedLevel))
          : ind;
      const target = nextTargetLevel(ind, sup);
      return {
        domainId,
        ind,
        target,
        title: `${DOMAINS[domainId].label} mission`,
        targetLabel: `${DOMAINS[domainId].label} (L${ind} → L${target})`,
        steps: ["Warm up with a familiar theme", "Practice one short trial", "Celebrate independence"],
        estimatedMinutes: 8,
        interestHook: interestHookLabel,
      };
    });
  }, [snaps, interestHookLabel]);

  const primaryMission = missions[0];
  const gr = computeGR(null, null);
  const showBiggestWin = exceedsMdc(gr);

  if (activeChildId == null) {
    return (
      <DashboardLayout>
        <div className="mx-auto max-w-4xl space-y-4 p-4">
          <h1 className="text-2xl font-semibold">Learn &amp; Play</h1>
          <p className="rounded border border-amber-200 bg-amber-50 p-4 type-body text-amber-950">
            Select an active child to view Learn &amp; Play missions and recommendations.
          </p>
        </div>
      </DashboardLayout>
    );
  }

  const whyConfidence =
    primaryMission && primaryMission.target > primaryMission.ind ? 0.85 : 0.55;
  const whyAiText = primaryMission
    ? `For ${DOMAINS[primaryMission.domainId].label}, we suggest Level ${primaryMission.target} — one step above what they can do alone (Level ${primaryMission.ind}), and not above what they can do with help.`
    : "We suggest the next level — one step above what they can do alone, and not above what they can do with help.";

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-4xl space-y-6 p-4">
        <h1 className="text-2xl font-semibold">Learn &amp; Play</h1>
        <PreValidationDisclaimer />
        <AiConsentToggle childId={activeChildId} />
        <ThemePreferenceToggle
          childId={activeChildId}
          resolution={themeQuery.data}
          disabled={themeQuery.status === "loading"}
        />
        <PartnerMirror
          latestEvent={latestEvents.data?.[0] ?? null}
          plans={supportPlan.establishedPlans}
          acknowledgePending={recordPartner.isPending}
          onAcknowledge={(event) =>
            recordPartner.mutate({
              functionalSupportEventId: event.id,
              actionId: event.responseId,
            })
          }
        />
        <SaidWhatTheyMeantPanel childId={activeChildId} />
        <button type="button" className="text-sm text-sky-700 underline" onClick={() => setWhyOpen(true)}>
          Why this recommendation?
        </button>
        <section>
          <h2 className="mb-2 text-lg font-medium">Capability snapshot</h2>
          <div className="grid gap-3 md:grid-cols-3">
            <div className="rounded border p-3">
              <h3 className="font-medium">By myself</h3>
              <ul className="text-sm">{columns.byMyself.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
            <div className="rounded border p-3">
              <h3 className="font-medium">With help</h3>
              <ul className="text-sm">{columns.withHelp.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
            <div className="rounded border p-3">
              <h3 className="font-medium">Working on</h3>
              <ul className="text-sm">{columns.working.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          </div>
        </section>
        {showBiggestWin ? (
          <p className="max-w-prose rounded bg-emerald-50 p-3 type-body text-emerald-900">
            Biggest win this period: real growth, bigger than everyday ups and downs (change: {gr.value}).
          </p>
        ) : (
          <p className="type-support">No change big enough to call out this period.</p>
        )}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-medium">Missions</h2>
            <Link href="/dashboard/learn-and-play/therapist" className="text-sm text-sky-700 underline">
              Therapist view
            </Link>
          </div>
          {missions.map((m) => (
            <MissionCard
              key={m.domainId}
              title={m.title}
              target={m.targetLabel}
              steps={m.steps}
              estimatedMinutes={m.estimatedMinutes}
              interestHook={m.interestHook}
              onStart={() => setLocation(`/play/domain/${m.domainId}`)}
              onConvertToRoutine={() =>
                setLocation(`/dashboard/learn-and-play/routines?domain=${m.domainId}`)
              }
            />
          ))}
        </section>
        <WhyThisDrawer
          open={whyOpen}
          onClose={() => setWhyOpen(false)}
          dataUsed={[
            "What they can do by themselves (we use the weakest skill in this area so we don’t jump ahead)",
            `Suggested practice level: Level ${primaryMission?.target ?? "?"}`,
            `Interest theme: ${interestHookLabel}`,
          ]}
          pattern="Next small step"
          confidence={whyConfidence}
          alternatives={[
            "Keep practicing the current level until it’s fluent",
            "Practice with more visual help",
          ]}
          rationaleId={`lap-rationale-${primaryMission?.domainId ?? "demo"}-L${primaryMission?.ind ?? 0}-L${primaryMission?.target ?? 0}`}
          aiText={whyAiText}
        />
      </div>
    </DashboardLayout>
  );
}
