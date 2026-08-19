import { DashboardLayout } from "@/components/layout/DashboardLayout";

export function LearnAndPlayUnavailable({ variant = "dashboard" }: { variant?: "dashboard" | "play" }) {
  const body = (
    <div className="mx-auto max-w-lg space-y-2 p-6">
      <h1 className="text-2xl font-semibold">Learn &amp; Play is not available</h1>
      <p className="text-sm text-muted-foreground">
        This feature is turned off until trial data is stored durably. It is not shown in production by
        default.
      </p>
    </div>
  );
  if (variant === "play") return body;
  return <DashboardLayout>{body}</DashboardLayout>;
}
