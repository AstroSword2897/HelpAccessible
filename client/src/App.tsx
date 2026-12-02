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
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import { useActiveChild } from "@/hooks/use-active-child";
import { VoiceTelemetryOwnerSync } from "@/hooks/use-voice-telemetry-owner";
import { useChildProfile } from "@/hooks/use-child-profile";
import { PolkaBackground } from "@/components/PolkaBackground";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { LearnAndPlayUnavailable } from "./pages/learn-and-play/LearnAndPlayUnavailable";
import { isLearnAndPlayUiEnabled } from "@/lib/learn-and-play/featureFlag";
import { LearnAndPlayOutboxReplay } from "@/lib/learn-and-play/useTrialOutboxReplay";

// Dashboard, assessment, therapist and Learn & Play pages load on demand (main bundle was 1.72 MB). The child
// tablet and the sign-in pages stay in the main bundle: Talk must open without waiting for another download.
const Overview = React.lazy(() => import("./pages/dashboard/Overview"));
const Configuration = React.lazy(() => import("./pages/dashboard/Configuration"));
const Logs = React.lazy(() => import("./pages/dashboard/Logs"));
const VoiceAnalytics = React.lazy(() => import("./pages/dashboard/VoiceAnalytics"));
const AdaptiveExplainability = React.lazy(() => import("./pages/dashboard/AdaptiveExplainability"));
const Progress = React.lazy(() => import("./pages/dashboard/Progress"));
const Account = React.lazy(() => import("./pages/dashboard/Account"));
const Diagnose = React.lazy(() => import("./pages/dashboard/Diagnose"));
const TestInbox = React.lazy(() => import("./pages/dashboard/TestInbox"));
const AbcLog = React.lazy(() => import("./pages/dashboard/AbcLog"));
const SkillAssessment = React.lazy(() => import("./pages/assessment/SkillAssessment"));
const Onboarding = React.lazy(() => import("./pages/Onboarding"));
const VisitPacket = React.lazy(() => import("./pages/dashboard/VisitPacket"));
const TherapistDashboard = React.lazy(() => import("./pages/dashboard/TherapistDashboard"));
const TherapistAccept = React.lazy(() => import("./pages/dashboard/TherapistAccept"));
const PlayHome = React.lazy(() => import("./pages/learn-and-play/PlayHome"));
const DomainPlay = React.lazy(() => import("./pages/learn-and-play/DomainPlay"));
const ActivityPlay = React.lazy(() => import("./pages/learn-and-play/ActivityPlay"));
const RoutineRuntimePage = React.lazy(() => import("./pages/learn-and-play/RoutineRuntimePage"));
const CaregiverLearnPlay = React.lazy(() => import("./pages/dashboard/CaregiverLearnPlay"));
const LearnPlayTherapistPanel = React.lazy(() => import("./pages/dashboard/LearnPlayTherapistPanel"));
const RoutineEditorPage = React.lazy(() => import("./pages/dashboard/RoutineEditorPage"));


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

/** Shown while an on-demand page downloads. */
function PageLoading() {
  return (
    <div role="status" aria-live="polite" className="flex min-h-[40vh] items-center justify-center text-muted-foreground">
      Loading…
    </div>
  );
}

function Router() {
  return (
    <React.Suspense fallback={<PageLoading />}>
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
    </React.Suspense>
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
        <ThemeSync />
        <VoiceTelemetryOwnerSync />
        <LearnAndPlayOutboxReplay />
        <Toaster />
        <PolkaBackground scrollEffect variant="dots">
          <Router />
        </PolkaBackground>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
