import { useState } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { useAuth } from "@/hooks/use-auth";
import { useQuery } from "@tanstack/react-query";
import { FileDown, Stethoscope } from "lucide-react";
import { MetricSource } from "@/components/metrics/MetricSource";
import { TherapistReviewPanel } from "@/components/review/TherapistReviewPanel";

async function fetchSummary(childId: number) {
  const res = await fetch(`/api/therapist/children/${childId}/summary`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to load summary");
  return res.json();
}

async function fetchExport(childId: number) {
  const res = await fetch(`/api/therapist/children/${childId}/export`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to load export");
  return res.json();
}

export default function TherapistDashboard() {
  const { children, user } = useAuth();
  const [chosenId, setChosenId] = useState<number | null>(null);
  // The linked children usually arrive after the first render (a fresh page load), so the selection is derived:
  // the therapist's choice while that child is still linked, otherwise the first linked child.
  const selectedId = children.some((c) => c.id === chosenId) ? chosenId : (children[0]?.id ?? null);

  const { data: summary, isLoading } = useQuery({
    queryKey: ["therapistSummary", selectedId],
    queryFn: () => fetchSummary(selectedId!),
    enabled: selectedId != null,
  });

  const handleExport = async () => {
    if (selectedId == null) return;
    const data = await fetchExport(selectedId);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `clinical-export-${selectedId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <DashboardLayout>
      <div className="max-w-4xl mx-auto">
        <h1 className="text-2xl font-bold flex items-center gap-2 mb-2">
          <Stethoscope className="w-7 h-7 text-primary" aria-hidden />
          Therapist view
        </h1>
        <p className="text-muted-foreground mb-6">
          Read-only access for {user?.name}. You cannot edit care plans or log ABC events; you can send the caregiver a
          review, and they decide.
        </p>

        {children.length === 0 ? (
          <p className="text-muted-foreground">No linked children. Ask a caregiver to send you an invite.</p>
        ) : (
          <>
            <label className="block text-sm font-medium mb-2">Child profile</label>
            <select
              className="mb-6 w-full max-w-md rounded-xl border border-border bg-card px-3 py-2"
              value={selectedId ?? ""}
              onChange={(e) => setChosenId(Number(e.target.value))}
            >
              {children.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            {isLoading && (
              <div className="flex justify-center py-12">
                <div className="animate-spin h-10 w-10 border-2 border-primary border-t-transparent rounded-full" />
              </div>
            )}

            {summary && (
              <div className="space-y-6">
                <div className="rounded-2xl border border-border bg-card p-6">
                  <h2 className="text-lg font-semibold">{summary.childProfile.displayName}</h2>
                  <p className="text-sm text-muted-foreground mt-1">
                    Ideas marked done: {summary.adherence28d.completedCount} of {summary.adherence28d.recommendedCount} suggested (
                    {Math.round(summary.adherence28d.rate * 100)}%)
                  </p>
                  <MetricSource metric="ideas_done" window="last 28 days" />
                  <button
                    type="button"
                    onClick={() => void handleExport()}
                    className="mt-4 inline-flex items-center gap-2 rounded-xl border border-border px-4 py-2 text-sm font-medium"
                  >
                    <FileDown className="w-4 h-4" aria-hidden />
                    Download clinical packet (JSON)
                  </button>
                </div>

                {summary.activePatterns.length > 0 && (
                  <div className="rounded-2xl border border-border bg-card p-6">
                    <h3 className="font-semibold mb-3">Active patterns</h3>
                    <ul className="space-y-2">
                      {summary.activePatterns.map((p: { patternId: string; title: string; summary: string }) => (
                        <li key={p.patternId} className="text-sm">
                          <span className="font-medium">{p.title}</span>
                          <p className="text-muted-foreground">{p.summary}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {summary.carePlanItems.length > 0 && (
                  <div className="rounded-2xl border border-border bg-card p-6">
                    <h3 className="font-semibold mb-3">Care plan</h3>
                    <ul className="space-y-2 text-sm">
                      {summary.carePlanItems.map((item: { id: number; goalText: string; status: string }) => (
                        <li key={item.id} className="border-b border-border/50 pb-2">
                          {item.goalText}
                          <span className="ml-2 text-xs text-muted-foreground">({item.status})</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <TherapistReviewPanel childId={selectedId!} planItems={summary.carePlanItems} />
              </div>
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
