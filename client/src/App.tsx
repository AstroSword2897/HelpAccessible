import React from "react";
import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";

// Import Pages
import Home from "./pages/Home";
import ChildTablet from "./pages/child/ChildTablet";
import Overview from "./pages/dashboard/Overview";
import Configuration from "./pages/dashboard/Configuration";
import Logs from "./pages/dashboard/Logs";
import VoiceAnalytics from "./pages/dashboard/VoiceAnalytics";
import AdaptiveExplainability from "./pages/dashboard/AdaptiveExplainability";
import Progress from "./pages/dashboard/Progress";
import Account from "./pages/dashboard/Account";
import Diagnose from "./pages/dashboard/Diagnose";
import TestInbox from "./pages/dashboard/TestInbox";
import AbcLog from "./pages/dashboard/AbcLog";
import SkillAssessment from "./pages/assessment/SkillAssessment";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import Onboarding from "./pages/Onboarding";
import { useActiveChild } from "@/hooks/use-active-child";
import { VoiceTelemetryOwnerSync } from "@/hooks/use-voice-telemetry-owner";
import { useChildProfile } from "@/hooks/use-child-profile";
import { PolkaBackground } from "@/components/PolkaBackground";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import VisitPacket from "./pages/dashboard/VisitPacket";
import TherapistDashboard from "./pages/dashboard/TherapistDashboard";
import TherapistAccept from "./pages/dashboard/TherapistAccept";
import PlayHome from "./pages/learn-and-play/PlayHome";
import DomainPlay from "./pages/learn-and-play/DomainPlay";
import ActivityPlay from "./pages/learn-and-play/ActivityPlay";
import RoutineRuntimePage from "./pages/learn-and-play/RoutineRuntimePage";
import CaregiverLearnPlay from "./pages/dashboard/CaregiverLearnPlay";
import LearnPlayTherapistPanel from "./pages/dashboard/LearnPlayTherapistPanel";
import RoutineEditorPage from "./pages/dashboard/RoutineEditorPage";
import { LearnAndPlayUnavailable } from "./pages/learn-and-play/LearnAndPlayUnavailable";
import { isLearnAndPlayUiEnabled } from "@/lib/learn-and-play/featureFlag";
import { LearnAndPlayOutboxReplay } from "@/lib/learn-and-play/useTrialOutboxReplay";
import { MotionTierRoot } from "@/lib/motion/MotionTierRoot";

function LearnAndPlayGate({
  children,
  variant = "dashboard",
}: {
  children: React.ReactNode;
  variant?: "dashboard" | "play";
}) {
  if (!isLearnAndPlayUiEnabled()) {
    return <LearnAndPlayUnavailable variant={variant} />;
  }
  return <>{children}</>;
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/login" component={Login} />
      <Route path="/signup" component={Signup} />
      <Route path="/forgot-password" component={ForgotPassword} />
      <Route path="/reset-password" component={ResetPassword} />
      <Route path="/welcome">
        <ProtectedRoute>
          <Onboarding />
        </ProtectedRoute>
      </Route>
      <Route path="/child">
        <ProtectedRoute>
          <ChildTablet />
        </ProtectedRoute>
      </Route>
      <Route path="/play/domain/:domainId/activity/:subdomainId">
        <ProtectedRoute>
          <LearnAndPlayGate variant="play">
            <ActivityPlay />
          </LearnAndPlayGate>
        </ProtectedRoute>
      </Route>
      <Route path="/play/domain/:domainId">
        <ProtectedRoute>
          <LearnAndPlayGate variant="play">
            <DomainPlay />
          </LearnAndPlayGate>
        </ProtectedRoute>
      </Route>
      <Route path="/play/routine">
        <ProtectedRoute>
          <LearnAndPlayGate variant="play">
            <RoutineRuntimePage />
          </LearnAndPlayGate>
        </ProtectedRoute>
      </Route>
      <Route path="/play">
        <ProtectedRoute>
          <LearnAndPlayGate variant="play">
            <PlayHome />
          </LearnAndPlayGate>
        </ProtectedRoute>
      </Route>
      <Route path="/assessment">
        <ProtectedRoute>
          <SkillAssessment />
        </ProtectedRoute>
      </Route>

      {/* Dashboard Routes */}
      <Route path="/dashboard">
        <ProtectedRoute>
          <Overview />
        </ProtectedRoute>
      </Route>
      <Route path="/dashboard/config">
        <ProtectedRoute>
          <Configuration />
        </ProtectedRoute>
      </Route>
      <Route path="/dashboard/analytics">
        <ProtectedRoute>
          <Logs />
        </ProtectedRoute>
      </Route>
      <Route path="/dashboard/voice-analytics">
        <ProtectedRoute>
          <VoiceAnalytics />
        </ProtectedRoute>
      </Route>
      <Route path="/dashboard/progress">
        <ProtectedRoute>
          <Progress />
        </ProtectedRoute>
      </Route>
      {/* Not in the caregiver menu (owner decision 2026-10-27); kept for staff and debugging. */}
      <Route path="/dashboard/adaptive">
        <ProtectedRoute>
          <AdaptiveExplainability />
        </ProtectedRoute>
      </Route>
      <Route path="/dashboard/diagnose">
        <ProtectedRoute>
          <Diagnose />
        </ProtectedRoute>
      </Route>
      <Route path="/dashboard/test-inbox">
        <ProtectedRoute>
          <TestInbox />
        </ProtectedRoute>
      </Route>
      <Route path="/dashboard/account">
        <ProtectedRoute>
          <Account />
        </ProtectedRoute>
      </Route>

      <Route path="/dashboard/visit-packet">
        <ProtectedRoute>
          <VisitPacket />
        </ProtectedRoute>
      </Route>

      <Route path="/dashboard/abc-log">
        <ProtectedRoute>
          <AbcLog />
        </ProtectedRoute>
      </Route>

      <Route path="/dashboard/learn-and-play/routines">
        <ProtectedRoute>
          <LearnAndPlayGate>
            <RoutineEditorPage />
          </LearnAndPlayGate>
        </ProtectedRoute>
      </Route>
      <Route path="/dashboard/learn-and-play/therapist">
        <ProtectedRoute>
          <LearnAndPlayGate>
            <LearnPlayTherapistPanel />
          </LearnAndPlayGate>
        </ProtectedRoute>
      </Route>
      <Route path="/dashboard/learn-and-play">
        <ProtectedRoute>
          <LearnAndPlayGate>
            <CaregiverLearnPlay />
          </LearnAndPlayGate>
        </ProtectedRoute>
      </Route>
      <Route path="/dashboard/therapist/accept" component={TherapistAccept} />
      <Route path="/dashboard/therapist">
        <ProtectedRoute>
          <TherapistDashboard />
        </ProtectedRoute>
      </Route>

      {/* Fallback to 404 */}
      <Route component={NotFound} />
    </Switch>
  );
}

function ThemeSync() {
  const { activeChildId } = useActiveChild();
  const { data: profile } = useChildProfile(activeChildId);

  const theme = profile?.theme === "calm" ? "calm" : "playful";

  // Caregiver app uses the light palette; strip any dark-mode class so login/dashboard stay readable.
  React.useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("dark");
    root.style.colorScheme = "light";
    root.classList.toggle("theme-calm", theme === "calm");
    root.classList.toggle("theme-playful", theme === "playful");
    root.dataset.visualTheme = theme;
  }, [theme]);

  return null;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <MotionTierRoot>
          <ThemeSync />
          <VoiceTelemetryOwnerSync />
          <LearnAndPlayOutboxReplay />
          <Toaster />
          <PolkaBackground scrollEffect variant="dots">
            <Router />
          </PolkaBackground>
        </MotionTierRoot>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
