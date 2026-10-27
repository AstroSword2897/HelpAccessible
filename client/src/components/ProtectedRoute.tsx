import React from "react";
import { Redirect, useLocation } from "wouter";
import { isSetupComplete, useAuth } from "@/hooks/use-auth";
import { useChildModeStatus } from "@/hooks/use-child-mode";
import { ChildModeLockedScreen } from "@/components/ChildModeLockedScreen";


/** Pathname only — tablet mode lives in the query (`/child?mode=talk`). */
export function pathnameOf(location: string): string {
  const q = location.indexOf("?");
  const h = location.indexOf("#");
  let end = location.length;
  if (q >= 0) end = Math.min(end, q);
  if (h >= 0) end = Math.min(end, h);
  const path = location.slice(0, end);
  return path.length > 0 ? path : "/";
}

/**
 * Surfaces the child may use while Child Mode is active (Talk / Playtime).
 * Everything else is caregiver functionality and stays behind the PIN wall.
 */
export function isChildSafeRoute(location: string): boolean {
  const path = pathnameOf(location);
  return path === "/child" || path.startsWith("/child/") || path === "/play" || path.startsWith("/play/");
}

/** @deprecated Prefer isChildSafeRoute — caregiver lock is fail-closed for non-child surfaces. */
export function isChildModeLockedRoute(location: string): boolean {
  return !isChildSafeRoute(location);
}

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { isLoading, isAuthenticated, children: authChildren, user } = useAuth();
  const childModeQuery = useChildModeStatus();
  const childMode = childModeQuery.data;

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-primary rounded-full border-t-transparent" />
      </div>
    );
  }

  if (!isAuthenticated) return <Redirect to="/login" />;

  if (!isChildSafeRoute(location)) {
    // Never flash caregiver UI on a tablet that may be in Child Mode: wait for a confirmed status.
    // Child-safe routes (/child, /play) skip this so Talk is never delayed.
    if (childModeQuery.isPending) {
      return (
        <div className="min-h-screen flex items-center justify-center">
          <div
            role="status"
            aria-label="Checking tablet mode"
            className="animate-spin w-8 h-8 border-2 border-primary rounded-full border-t-transparent"
          />
        </div>
      );
    }
    // Fail closed: if Child Mode status can't be confirmed, don't show caregiver content.
    if (childModeQuery.isError) {
      return (
        <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
          <p className="text-lg">We couldn't check whether a child is using this tablet.</p>
          <button
            type="button"
            className="rounded-md bg-primary px-4 py-2 text-primary-foreground"
            onClick={() => void childModeQuery.refetch()}
          >
            Try again
          </button>
        </div>
      );
    }
    // Fail closed: any authenticated non-child surface requires caregiver PIN while Child Mode is on.
    if (childMode?.active) {
      return <ChildModeLockedScreen />;
    }
  }

  const role = user?.role ?? "caregiver";
  const path = pathnameOf(location);
  const isTherapistRoute = path.startsWith("/dashboard/therapist");
  const isAcceptRoute = path === "/dashboard/therapist/accept";

  if (role === "therapist" && !isTherapistRoute && !isAcceptRoute) {
    return <Redirect to="/dashboard/therapist" />;
  }
  if (role !== "therapist" && isTherapistRoute && !isAcceptRoute) {
    return <Redirect to="/dashboard" />;
  }

  if (role === "therapist") {
    return <>{children}</>;
  }

  // D-1: enforce the guided first-run flow from the server's setup record, the same on every device and browser.
  // Not from browser storage, and not from "has a child" (sign-up already creates one).
  const onboardingComplete = isSetupComplete(authChildren);
  const isWelcomeRoute = path === "/welcome";

  if (!isWelcomeRoute) {
    if (!onboardingComplete) {
      return <Redirect to="/welcome" />;
    }
    if (authChildren.length === 0) {
      return <Redirect to="/welcome" />;
    }
  }

  return <>{children}</>;
}
