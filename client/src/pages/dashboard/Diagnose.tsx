import { useCallback, useEffect, useState } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { ExternalLink, ClipboardCheck, BookOpen, Stethoscope, AlertCircle } from "lucide-react";

const STORAGE_KEY = "auxel_diagnose_checklist_v1";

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
  const [checked, setChecked] = useState<Record<string, boolean>>({});

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setChecked(JSON.parse(raw) as Record<string, boolean>);
    } catch {
      /* ignore */
    }
  }, []);

  const persist = useCallback((next: Record<string, boolean>) => {
    setChecked(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, []);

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
            Saved only in this browser&apos;s local storage. Clearing site data resets the checklist.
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
