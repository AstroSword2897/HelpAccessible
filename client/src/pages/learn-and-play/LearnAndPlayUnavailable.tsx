import { Link } from "wouter";
import { DashboardLayout } from "@/components/layout/DashboardLayout";

/**
 * Shown where Learn & Play is turned off (V1: off; v1_intel A-2). The `play` variant is what a child sees on a locked
 * tablet that reaches a /play link (an old bookmark or shortcut): it says so plainly and always offers the way back to
 * Talk, so a gate is never a dead end for communication (V1 invariant: Talk availability; found by the V1 exclusions
 * synthetic, plan 1.3).
 */
export function LearnAndPlayUnavailable({ variant = "dashboard" }: { variant?: "dashboard" | "play" }) {
  if (variant === "play") {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center gap-6 p-6 text-center">
        <h1 className="text-2xl font-semibold">Games are not on right now</h1>
        <Link
          href="/child"
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-2xl bg-primary px-8 py-4 text-lg font-semibold text-primary-foreground"
        >
          Go to Talk
        </Link>
      </div>
    );
  }
  return (
    <DashboardLayout>
      <div className="mx-auto max-w-lg space-y-2 p-6">
        <h1 className="text-2xl font-semibold">Learn &amp; Play is not available</h1>
        <p className="text-sm text-muted-foreground">
          This feature is turned off until trial data is stored durably. It is not shown in production by default.
        </p>
      </div>
    </DashboardLayout>
  );
}
