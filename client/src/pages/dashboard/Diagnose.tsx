import { DashboardLayout } from "@/components/layout/DashboardLayout";

export default function Diagnose() {
  return (
    <DashboardLayout>
      <div className="space-y-6">
        <h1 className="text-2xl font-display font-bold text-foreground">Diagnose</h1>
        <p className="text-muted-foreground max-w-2xl">
          Tools and information to support screening and diagnosis-related decisions. This area will expand with
          resources, observation tracking, and links to validated tools. AuXel does not provide a medical diagnosis;
          use results to inform conversations with your care team.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border bg-card p-6 shadow-sm">
            <h2 className="font-display font-semibold text-lg mb-2">Screening &amp; observations</h2>
            <p className="text-sm text-muted-foreground">
              Log observations, link to common screening tools (e.g. M-CHAT, CARS), and keep notes in one place for
              visits with your pediatrician or specialist.
            </p>
          </div>
          <div className="rounded-2xl border bg-card p-6 shadow-sm">
            <h2 className="font-display font-semibold text-lg mb-2">Resources</h2>
            <p className="text-sm text-muted-foreground">
              Curated links to evidence-based information on autism spectrum, co-occurring conditions, and
              next-step resources. Content coming soon.
            </p>
          </div>
        </div>
        <div className="min-h-[20vh] rounded-2xl border-2 border-dashed border-muted-foreground/20 bg-card/50 flex items-center justify-center">
          <span className="text-muted-foreground text-sm">More features coming soon</span>
        </div>
      </div>
    </DashboardLayout>
  );
}
