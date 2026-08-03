import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  DOMAINS,
  DOMAIN_IDS,
  computeGR,
  exceedsMdc,
  mockSnapshotsForChild,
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
import { useActiveChild } from "@/hooks/use-active-child";
import { useAuth } from "@/hooks/use-auth";

export default function CaregiverLearnPlay() {
  const { activeChildId } = useActiveChild();
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const [whyOpen, setWhyOpen] = useState(false);

  const snaps = useMemo(
    () => (activeChildId ? mockSnapshotsForChild(activeChildId) : []),
    [activeChildId],
  );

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

  const missions = DOMAIN_IDS.slice(0, 3).map((domainId) => {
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
      title: `${DOMAINS[domainId].label} mission`,
      target: `${DOMAINS[domainId].label} (L${ind} → L${target})`,
      steps: ["Warm up with a preferred interest", "Practice one short trial", "Celebrate independence"],
      estimatedMinutes: 8,
      interestHook: "trains / dinosaurs",
    };
  });

  const gr = computeGR(2, 3);
  const showBiggestWin = exceedsMdc(gr);

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-4xl space-y-6 p-4">
        <h1 className="text-2xl font-semibold">Learn &amp; Play</h1>
        <PreValidationDisclaimer />
        {user?.id != null ? <AiConsentToggle userId={user.id} /> : null}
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
          <p className="rounded bg-emerald-50 p-3 text-sm text-emerald-900">
            Biggest win this period: growth exceeded MDC (Δ={gr.value}).
          </p>
        ) : (
          <p className="text-sm text-slate-500">No MDC-sized growth callout this period.</p>
        )}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-medium">Missions</h2>
            <Link href="/dashboard/learn-and-play/therapist" className="text-sm text-sky-700 underline">
              Therapist telemetry
            </Link>
          </div>
          {missions.map((m) => (
            <MissionCard
              key={m.domainId}
              title={m.title}
              target={m.target}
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
          dataUsed={["independentLevel rollup (min)", "nextTargetLevel", "interest theme"]}
          pattern="growth_step"
          confidence={0.72}
          alternatives={["Stay at current level for fluency", "Practice with visual help"]}
          rationaleId="lap-rationale-demo"
          aiText="Suggested next level is one step above independence, capped by support."
        />
      </div>
    </DashboardLayout>
  );
}
