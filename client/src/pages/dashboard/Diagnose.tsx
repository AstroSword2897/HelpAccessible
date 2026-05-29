import { useCallback, useEffect, useMemo, useState } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { ExternalLink, ClipboardCheck, BookOpen, Stethoscope, AlertCircle } from "lucide-react";
import { useActiveChild } from "@/hooks/use-active-child";
import { useSkillAssessment } from "@/hooks/use-skill-assessment";

const STORAGE_KEY_BASE = "auxel_diagnose_checklist_v1";

const DEFAULT_ITEMS = [
  { id: "mchat", label: "Reviewed developmental screening tools (e.g. M-CHAT) with your clinician" },
  { id: "notes", label: "Prepared notes on communication, social, and sensory patterns you observe" },
  { id: "school", label: "Gathered school or daycare observations (if applicable)" },
  { id: "meds", label: "Listed current medications and therapies" },
  { id: "questions", label: "Wrote down questions for your next appointment" },
] as const;

const EXTERNAL_RESOURCES: Array<{ title: string; href: string; note: string }> = [
  {
    title: "CDC — Autism spectrum disorder",
    href: "https://www.cdc.gov/autism/",
    note: "U.S. public health overview and screening guidance.",
  },
  {
    title: "WHO — Autism",
    href: "https://www.who.int/news-room/fact-sheets/detail/autism-spectrum-disorders",
    note: "Global fact sheet; not a substitute for local clinical care.",
  },
  {
    title: "NIMH — Autism spectrum disorder",
    href: "https://www.nimh.nih.gov/health/topics/autism-spectrum-disorders-asd",
    note: "Research-focused introduction and finding help.",
  },
];

export default function Diagnose() {
  const { activeChildId } = useActiveChild();
  const { data: assessment, isLoading: assessmentLoading } = useSkillAssessment(activeChildId);

  const checklistStorageKey = useMemo(() => {
    if (activeChildId == null) return null;
    return `${STORAGE_KEY_BASE}:${activeChildId}`;
  }, [activeChildId]);

  const [checked, setChecked] = useState<Record<string, boolean>>({});

  useEffect(() => {
    try {
      if (!checklistStorageKey) return;
      const raw = localStorage.getItem(checklistStorageKey);
      if (raw) setChecked(JSON.parse(raw) as Record<string, boolean>);
    } catch {
      /* ignore */
    }
  }, [checklistStorageKey]);

  const persist = useCallback((next: Record<string, boolean>) => {
    setChecked(next);
    try {
      if (!checklistStorageKey) return;
      localStorage.setItem(checklistStorageKey, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, [checklistStorageKey]);

  const toggle = (id: string) => {
    persist({ ...checked, [id]: !checked[id] });
  };

  const doneCount = DEFAULT_ITEMS.filter((i) => checked[i.id]).length;

  return (
    <DashboardLayout>
      <div className="space-y-8 max-w-3xl">
        <div>
          <h1 className="text-2xl font-display font-bold text-foreground flex items-center gap-2">
            <Stethoscope className="w-7 h-7 text-primary" aria-hidden />
            Diagnose &amp; care navigation
          </h1>
          <p className="text-muted-foreground mt-2">
            AUX-2: structured support for <strong className="text-foreground">screening, preparation, and next steps</strong>{" "}
            — not a medical diagnosis. AuXel does not replace clinicians; use this hub to organize information for your
            care team.
          </p>
        </div>

        {/* Assessment snapshot (data-informed prep; not diagnosis) */}
        {activeChildId == null ? (
          <div className="rounded-2xl border border-border bg-card p-6 text-muted-foreground">
            Select a child from the dashboard to generate visit preparation content.
          </div>
        ) : assessmentLoading ? (
          <div className="rounded-2xl border border-border bg-card p-6">
            <div className="flex items-center gap-3">
              <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary" />
              <div className="text-sm text-muted-foreground">Loading your latest assessment…</div>
            </div>
          </div>
        ) : assessment ? (
          <section className="rounded-2xl border bg-card p-6 shadow-sm">
            <h2 className="font-display font-semibold text-lg mb-1 flex items-center gap-2">
              <Stethoscope className="w-5 h-5 text-primary" aria-hidden />
              Latest assessment snapshot
            </h2>
            <p className="text-sm text-muted-foreground mb-4">
              Use this summary as a structured prep packet for your clinician. AuXel is not a medical diagnosis tool.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-border/60 bg-muted/30 p-4">
                <div className="text-xs text-muted-foreground">Completed</div>
                <div className="font-semibold">
                  {new Date(assessment.completedAt ?? Date.now()).toLocaleDateString()}
                </div>
              </div>
              <div className="rounded-xl border border-border/60 bg-muted/30 p-4">
                <div className="text-xs text-muted-foreground">Recommended tablet complexity</div>
                <div className="font-semibold">{assessment.recommendedComplexity}</div>
              </div>
            </div>

            <div className="mt-4">
              <div className="text-sm font-semibold">Most support-needed areas</div>
              {(() => {
                const entries = Object.entries(assessment.domainScores) as Array<[string, unknown]>;
                const ordered = entries
                  .filter(([, v]) => typeof v === "number")
                  .sort((a, b) => (a[1] as number) - (b[1] as number))
                  .slice(0, 2);
                if (ordered.length === 0) return null;
                return (
                  <ul className="mt-2 text-sm text-muted-foreground list-disc pl-5 space-y-1">
                    {ordered.map(([k, v]) => (
                      <li key={k}>
                        <span className="text-foreground font-medium">
                          {k}
                        </span>{" "}
                        (score {v as number})
                      </li>
                    ))}
                  </ul>
                );
              })()}
            </div>

            <div className="mt-5 flex flex-wrap gap-3">
              <a
                href="/assessment"
                className="inline-flex items-center justify-center rounded-xl bg-primary px-4 py-2 font-semibold text-primary-foreground"
              >
                Update assessment
              </a>
              <a
                href="/dashboard/config"
                className="inline-flex items-center justify-center rounded-xl border border-border/70 bg-card px-4 py-2 font-semibold text-foreground"
              >
                Apply complexity in Configuration
              </a>
              <a
                href="/dashboard/visit-packet"
                className="inline-flex items-center justify-center rounded-xl border border-border/70 bg-card px-4 py-2 font-semibold text-foreground"
              >
                Export visit packet
              </a>
              <a
                href="/dashboard/abc-log"
                className="inline-flex items-center justify-center rounded-xl border border-border/70 bg-card px-4 py-2 font-semibold text-foreground"
              >
                ABC quick log
              </a>
            </div>
          </section>
        ) : (
          <div className="rounded-2xl border border-border bg-card p-6 text-muted-foreground">
            No assessment found for this child yet. Run the skill assessment to generate a tailored visit prep snapshot.
          </div>
        )}

        <div
          className="rounded-2xl border border-amber-200/80 bg-amber-50/80 dark:bg-amber-950/20 dark:border-amber-800/50 p-4 flex gap-3"
          role="status"
        >
          <AlertCircle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden />
          <p className="text-sm text-amber-900 dark:text-amber-100">
            <strong>Medical disclaimer:</strong> Nothing here diagnoses autism or any condition. Screening tools and
            external links are for education only. Always follow your physician, psychologist, or regional guidance.
          </p>
        </div>

        <section className="rounded-2xl border bg-card p-6 shadow-sm">
          <h2 className="font-display font-semibold text-lg mb-1 flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-primary" aria-hidden />
            Visit preparation checklist
          </h2>
          <p className="text-sm text-muted-foreground mb-4">
            Saved per-child in this browser&apos;s local storage. Clearing site data resets the checklist.
          </p>
          <ul className="space-y-3">
            {DEFAULT_ITEMS.map((item) => (
              <li key={item.id} className="flex items-start gap-3">
                <input
                  type="checkbox"
                  id={item.id}
                  checked={Boolean(checked[item.id])}
                  onChange={() => toggle(item.id)}
                  className="mt-1 h-4 w-4 rounded border-border"
                />
                <label htmlFor={item.id} className="text-sm text-foreground cursor-pointer leading-snug">
                  {item.label}
                </label>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground mt-4">
            Progress: {doneCount}/{DEFAULT_ITEMS.length} items checked.
          </p>
        </section>

        <section className="rounded-2xl border bg-card p-6 shadow-sm">
          <h2 className="font-display font-semibold text-lg mb-3 flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-primary" aria-hidden />
            Evidence-based references (external)
          </h2>
          <ul className="space-y-4">
            {EXTERNAL_RESOURCES.map((r) => (
              <li key={r.href} className="border-b border-border/60 last:border-0 pb-4 last:pb-0">
                <a
                  href={r.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-primary hover:underline inline-flex items-center gap-1"
                >
                  {r.title}
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden />
                </a>
                <p className="text-sm text-muted-foreground mt-1">{r.note}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-2xl border bg-muted/30 p-6">
          <h2 className="font-display font-semibold text-lg mb-2">What belongs in AuXel vs. the clinic?</h2>
          <ul className="text-sm text-muted-foreground space-y-2 list-disc pl-5">
            <li>
              <strong className="text-foreground">In AuXel:</strong> child tablet communication logs, skill assessment
              results, caregiver configuration — all scoped to your account.
            </li>
            <li>
              <strong className="text-foreground">With clinicians:</strong> formal diagnosis, medication, individualized
              education plans, and crisis support.
            </li>
          </ul>
        </section>
      </div>
    </DashboardLayout>
  );
}
