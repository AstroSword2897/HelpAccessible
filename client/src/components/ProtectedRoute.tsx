import React from "react";
import { Redirect, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { useChildModeStatus } from "@/hooks/use-child-mode";
import { ChildModeLockedScreen } from "@/components/ChildModeLockedScreen";

const ONBOARDING_COMPLETE_KEY = "auxel_onboarding_complete_v1";

/** Playtime gameplay itself — legitimately reachable while a session is in child mode. */
function isChildSafeRoute(location: string): boolean {
  return location === "/child" || location === "/play" || location.startsWith("/play/");
}

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { isLoading, isAuthenticated, children: authChildren, user } = useAuth();
  const { data: childMode } = useChildModeStatus();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-primary rounded-full border-t-transparent" />
      </div>
    );
  }

  if (!isAuthenticated) return <Redirect to="/login" />;

  if (childMode?.active && !isChildSafeRoute(location)) {
    return <ChildModeLockedScreen />;
  }

  const role = user?.role ?? "caregiver";
  const isTherapistRoute = location.startsWith("/dashboard/therapist");
  const isAcceptRoute = location === "/dashboard/therapist/accept";

  if (role === "therapist" && !isTherapistRoute && !isAcceptRoute) {
    return <Redirect to="/dashboard/therapist" />;
  }
  if (role !== "therapist" && isTherapistRoute && !isAcceptRoute) {
    return <Redirect to="/dashboard" />;
  }

  if (role === "therapist") {
    return <>{children}</>;
  }

  // Enforce completion of the guided first-run flow before letting caregivers into the main app.
  // Returning caregivers with existing child profiles should not be blocked by a fresh browser
  // missing the local onboarding flag (Playwright, new device, cleared storage).
  const localOnboardingComplete =
    (() => { try { return window.localStorage.getItem(ONBOARDING_COMPLETE_KEY) === "1"; } catch { return false; } })();
  const onboardingComplete = localOnboardingComplete || authChildren.length > 0;
  const isWelcomeRoute = location === "/welcome";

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

