import { useMemo } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { useActiveChild } from "@/hooks/use-active-child";
import { useAdaptiveHistory, useAdaptiveState } from "@/hooks/use-adaptive-state";
import { useInstructionalDecisions } from "@/hooks/use-instructional-safety";
import { Link } from "wouter";

export default function AdaptiveExplainability() {
  const { children, activeChildId, activeChild, setActiveChildId } = useActiveChild();
  const { data: adaptiveState, isLoading } = useAdaptiveState(activeChildId);
  const { data: history = [] } = useAdaptiveHistory(activeChildId, { limit: 10, offset: 0 });
  const { data: instructionalDecisions = [] } = useInstructionalDecisions(activeChildId, 12);

  const childOptions = children;
  const metrics = adaptiveState?.uiContract.metrics;
  const ruleTrace = adaptiveState?.audit?.evaluation.trace ?? [];
  const recentEvents = useMemo(() => history.slice(0, 6), [history]);

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-3xl font-display font-bold text-foreground">Adaptive Engine</h1>
            <p className="text-muted-foreground">
              Deterministic landscape, UI contract, and rule trace for the current child context.
            </p>
          </div>
          <label className="flex items-center gap-3 text-sm font-medium">
            <span>Child</span>
            <select
              className="rounded-xl border bg-background px-3 py-2"
              value={activeChildId ?? ""}
              onChange={(event) => setActiveChildId(Number(event.target.value))}
            >
              {childOptions.map((child) => (
                <option key={child.id} value={child.id}>
                  {child.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {!activeChildId ? (
          <div className="rounded-2xl border bg-card p-6 text-muted-foreground">
            No child profile is available for adaptive explainability yet.
          </div>
        ) : isLoading || !adaptiveState ? (
          <div className="rounded-2xl border bg-card p-6 text-muted-foreground">
            Loading adaptive state...
          </div>
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-3">
              <MetricCard label="Landscape" value={adaptiveState.uiContract.landscape.replaceAll("_", " ")} />
              <MetricCard label="Session load" value={adaptiveState.uiContract.metrics.sessionLoadScore.toFixed(2)} />
              <MetricCard label="Choices" value={String(adaptiveState.uiContract.maxSimultaneousChoices)} />
            </div>

            <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
              <section className="rounded-3xl border bg-card p-6 shadow-sm">
                <h2 className="text-xl font-display font-bold">Derived UI Contract</h2>
                <div className="mt-4 grid gap-3 text-sm text-muted-foreground md:grid-cols-2">
                  <InfoRow label="Child" value={activeChild?.name ?? "Unknown"} />
                  <InfoRow label="Visible Modes" value={adaptiveState.uiContract.visibleModes.join(", ")} />
                  <InfoRow label="Allowed Actions" value={adaptiveState.uiContract.allowedActions.join(", ")} />
                  <InfoRow label="Forbidden Actions" value={adaptiveState.uiContract.forbiddenActions.join(", ") || "None"} />
                  <InfoRow label="Interaction Density" value={adaptiveState.uiContract.interactionDensity} />
                  <InfoRow label="Sensory Intensity" value={adaptiveState.uiContract.sensoryIntensity} />
                  <InfoRow label="Transition Gate" value={adaptiveState.uiContract.transitionGate ? "On" : "Off"} />
                  <InfoRow label="Single Focus" value={adaptiveState.uiContract.singleFocus ? "On" : "Off"} />
                  <InfoRow label="Audio Enabled" value={adaptiveState.uiContract.audioEnabled ? "Yes" : "No"} />
                </div>
                {metrics && (
                  <div className="mt-6 rounded-2xl bg-muted/40 p-4 text-sm">
                    <p className="font-semibold text-foreground">Ephemeral Metrics</p>
                    <p className="mt-2 text-muted-foreground">
                      Communication success {metrics.communicationSuccessRate.toFixed(2)} | Adaptation consistency{" "}
                      {metrics.adaptationConsistencyScore.toFixed(2)}
                    </p>
                  </div>
                )}
              </section>

              <section className="rounded-3xl border bg-card p-6 shadow-sm">
                <h2 className="text-xl font-display font-bold">Policy Trace</h2>
                <div className="mt-4 space-y-3">
                  {ruleTrace.length ? ruleTrace.map((step) => (
                    <div key={`${step.ruleId}-${step.reason}`} className="rounded-2xl border px-4 py-3 text-sm">
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-semibold text-foreground">{step.ruleId}</span>
                        <span className="text-xs uppercase tracking-wide text-muted-foreground">{step.reason}</span>
                      </div>
                      <p className="mt-1 text-muted-foreground">{step.explanation}</p>
                    </div>
                  )) : (
                    <div className="rounded-2xl border border-dashed px-4 py-4 text-sm text-muted-foreground">
                      No policy trace is available yet. Interacting with the tablet or applying adaptive events will populate the
                      deterministic rule history shown here.
                    </div>
                  )}
                </div>
              </section>
            </div>

            <section className="rounded-3xl border bg-card p-6 shadow-sm">
              <h2 className="text-xl font-display font-bold">Why this changed</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Committed instructional decisions, not raw vectors.
              </p>
              <div className="mt-4 space-y-3">
                {instructionalDecisions.length ? instructionalDecisions.map((row) => (
                  <div key={row.id} className="rounded-2xl border px-4 py-3 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-semibold text-foreground">{row.decision.explanation ?? row.decision.actionId}</span>
                      <span className="text-xs uppercase tracking-wide text-muted-foreground">{row.decision.reason}</span>
                    </div>
                    <p className="mt-1 text-muted-foreground">
                      Strategy {row.decision.strategyId ?? "none"} · Evidence {row.decision.evidenceTier} ·{" "}
                      {row.decision.applied ? "Applied" : "Not applied"}
                    </p>
                  </div>
                )) : (
                  <div className="rounded-2xl border border-dashed px-4 py-4 text-sm text-muted-foreground">
                    No instructional decisions have been committed yet.
                  </div>
                )}
              </div>
            </section>

            <section className="rounded-3xl border bg-card p-6 shadow-sm">
              <h2 className="text-xl font-display font-bold">Recent Adaptive History</h2>
              <div className="mt-4 space-y-3">
                {recentEvents.length ? recentEvents.map((entry) => (
                  <div key={`${entry.snapshot.sequenceNumber}-${entry.event.eventId}`} className="rounded-2xl border px-4 py-3 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-semibold text-foreground">
                        Seq {entry.snapshot.sequenceNumber} - {entry.event.eventType}
                      </span>
                      <span className="text-muted-foreground">
                        {new Date(entry.snapshot.createdAtMs).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-1 text-muted-foreground">
                      Regulation {entry.snapshot.state.regulationStability.toFixed(2)} | Session demand{" "}
                      {entry.snapshot.state.sessionDemand.toFixed(2)}
                    </p>
                  </div>
                )) : (
                  <div className="rounded-2xl border border-dashed px-4 py-4 text-sm text-muted-foreground">
                    No adaptive events have been applied yet. Start a lesson, game, or communication interaction to generate explainable
                    state changes for {activeChild?.name ?? "this child"}.
                    <div className="mt-4 flex flex-wrap gap-3">
                      <Link href="/child" className="rounded-xl bg-primary px-4 py-2 font-medium text-primary-foreground hover:bg-primary/90">
                        Open tablet
                      </Link>
                      <Link href="/assessment" className="rounded-xl border border-border px-4 py-2 font-medium text-foreground hover:bg-muted">
                        Review assessment
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-3xl border bg-card p-5 shadow-sm">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-display font-bold text-foreground">{value}</p>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-muted/30 px-4 py-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-foreground">{value}</p>
    </div>
  );
}
