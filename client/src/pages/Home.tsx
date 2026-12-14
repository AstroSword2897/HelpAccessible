import { useState } from "react";
import { Link, useLocation } from "wouter";
import {
  Sparkles,
  BookOpenCheck,
  LayoutGrid,
  ArrowRight,
  LogIn,
  UserPlus,
  LogOut,
  ShieldCheck,
  HeartHandshake,
  LockKeyhole,
} from "lucide-react";
import { AppLogoLockup } from "@/components/AppLogo";
import { motion } from "framer-motion";
import { isSetupComplete, useAuth } from "@/hooks/use-auth";
import { useParentalControls } from "@/hooks/use-parental-controls";
import { useChildModeStatus, useExitChildMode } from "@/hooks/use-child-mode";
import { PinExitModal } from "@/pages/child/tablet/PinExitModal";
import { HomeRefresh } from "@/pages/home/HomeRefresh";
import { isUiRefreshEnabled } from "@/lib/uiRefreshFlag";


export default function Home() {
  const [, setLocation] = useLocation();
  const { user, isLoading, logout, children } = useAuth();
  const { data: parentalControls, isLoading: parentalLoading } = useParentalControls();
  const { data: childMode } = useChildModeStatus();
  const { mutateAsync: exitChildMode } = useExitChildMode();
  const [showDashboardPin, setShowDashboardPin] = useState(false);
  // D-1: from the server's setup record, the same on every device.
  const onboardingComplete = isSetupComplete(children);
  const canOpenDashboard = onboardingComplete && children.length > 0;
  // Honor Configuration → "Require this PIN to leave the child tablet" (pinLockEnabled).
  // Fail closed while parental controls are still loading / unknown.
  const requirePinForDashboard =
    parentalLoading || parentalControls == null || parentalControls.pinLockEnabled === true;

  async function goToDashboard(pin?: string) {
    try {
      if (childMode?.active) {
        await exitChildMode(pin);
      }
      setLocation("/dashboard");
    } catch {
      setShowDashboardPin(true);
    }
  }

  function onOpenDashboardClick() {
    if (!canOpenDashboard) {
      setLocation("/welcome");
      return;
    }
    if (requirePinForDashboard) {
      setShowDashboardPin(true);
      return;
    }
    void goToDashboard(undefined);
  }

  const pinModal = (
    <PinExitModal
      open={showDashboardPin}
      title="Caregiver PIN required"
      description="Enter the PIN to open the dashboard."
      onClose={() => setShowDashboardPin(false)}
      onVerified={(pin) => {
        setShowDashboardPin(false);
        void goToDashboard(pin);
      }}
    />
  );

  function signOut() {
    logout.mutate(undefined, { onSuccess: () => { window.location.href = "/"; } });
  }

  // UI refresh (docs/UI_REFRESH.md, Phase 2): same logic and PIN gate, new presentation.
  if (isUiRefreshEnabled()) {
    return (
      <>
        {pinModal}
        <HomeRefresh
          user={user ?? null}
          isLoading={isLoading}
          childCount={children.length}
          canOpenDashboard={canOpenDashboard}
          onOpenDashboard={onOpenDashboardClick}
          onSignOut={signOut}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen px-4 py-8 md:py-12">
      {pinModal}
      <div className="absolute right-4 top-4 flex items-center gap-3 z-10">
        {!isLoading && (
          user ? (
            <>
              <span className="text-muted-foreground text-sm font-medium hidden sm:inline">{user.name}</span>
              <button
                type="button"
                onClick={signOut}
                className="flex items-center gap-2 px-4 py-2 rounded-2xl border border-border bg-white/90 text-foreground hover:bg-white font-medium text-sm shadow-[var(--shadow-premium)]"
              >
                <LogOut className="w-4 h-4" /> Sign out
              </button>
            </>
          ) : (
            <>
              <Link href="/login" className="flex items-center gap-2 px-4 py-2 rounded-2xl border border-border bg-white/90 text-foreground hover:bg-white font-medium text-sm">
                <LogIn className="w-4 h-4" /> Sign in
              </Link>
              <Link href="/signup" className="flex items-center gap-2 px-4 py-2 rounded-2xl bg-primary text-primary-foreground hover:bg-primary/90 font-medium text-sm shadow-sm">
                <UserPlus className="w-4 h-4" /> Sign up
              </Link>
            </>
          )
        )}
      </div>

      <div className="mx-auto flex max-w-5xl flex-col gap-16 pt-20 md:pt-24">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          className="surface-premium rounded-[2rem] px-8 py-14 md:px-14 md:py-16"
        >
          <div className="max-w-2xl mx-auto text-center">
            <AppLogoLockup className="items-center text-center" subtitle="Communication support with caregiver guidance" />

            <p className="mt-10 text-lg md:text-xl leading-8 text-muted-foreground">
              Set up communication tools for your child, run a skill assessment, and review caregiver insights — with privacy and consent at the center.
            </p>

            <div className="mt-12 flex flex-wrap justify-center gap-3">
              {user ? (
                <>
                  <Link
                    href="/welcome"
                    className="inline-flex items-center gap-2 rounded-2xl bg-primary px-8 py-3.5 text-base font-semibold text-primary-foreground shadow-[0_8px_24px_hsla(207,90%,54%,0.28)] hover:bg-primary/90 transition-colors"
                  >
                    Continue setup <ArrowRight className="h-4 w-4" />
                  </Link>
                  <button
                    type="button"
                    onClick={onOpenDashboardClick}
                    className="inline-flex items-center gap-2 rounded-2xl border border-border bg-white px-8 py-3.5 text-base font-semibold text-foreground hover:bg-muted/60 transition-colors"
                  >
                    {canOpenDashboard ? "Open dashboard" : "Finish setup"}
                  </button>
                </>
              ) : (
                <>
                  <Link
                    href="/signup"
                    className="inline-flex items-center gap-2 rounded-2xl bg-primary px-8 py-3.5 text-base font-semibold text-primary-foreground shadow-[0_8px_24px_hsla(207,90%,54%,0.28)] hover:bg-primary/90 transition-colors"
                  >
                    Get started <ArrowRight className="h-4 w-4" />
                  </Link>
                  <Link
                    href="/login"
                    className="inline-flex items-center gap-2 rounded-2xl border border-border bg-white px-8 py-3.5 text-base font-semibold text-foreground hover:bg-muted/60 transition-colors"
                  >
                    Sign in
                  </Link>
                </>
              )}
            </div>

            {user && (
              <p className="mt-8 text-sm text-muted-foreground">
                Signed in as <span className="font-semibold text-foreground">{user.name}</span>
                {children.length > 0
                  ? ` · ${children.length} child profile${children.length === 1 ? "" : "s"}`
                  : " · setup will create your first child profile"}
              </p>
            )}
          </div>

          <div className="mt-14 grid gap-6 md:grid-cols-3 max-w-3xl mx-auto">
            {[
              {
                title: "Consent first",
                icon: HeartHandshake,
                description: "Voice features stay opt-in and child-scoped.",
              },
              {
                title: "Security by default",
                icon: LockKeyhole,
                description: "Recovery flows are rate-limited and short-lived.",
              },
              {
                title: "Ethical boundaries",
                icon: ShieldCheck,
                description: "Supports communication — not diagnosis or crisis care.",
              },
            ].map((item) => (
              <div key={item.title} className="text-center px-2">
                <item.icon className="mx-auto h-5 w-5 text-primary" strokeWidth={1.8} aria-hidden />
                <p className="mt-3 text-sm font-semibold text-foreground">{item.title}</p>
                <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{item.description}</p>
              </div>
            ))}
          </div>
        </motion.div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {[
            {
              href: "/welcome",
              title: "Guided setup",
              body: "Confirm child details and choose the best next step.",
              cta: user ? "Continue" : "Preview",
              icon: Sparkles,
            },
            {
              href: "/assessment",
              title: "Skill assessment",
              body: "Map support needs into tablet complexity.",
              cta: "Start",
              icon: BookOpenCheck,
            },
            {
              href: canOpenDashboard ? "/dashboard" : "/welcome",
              title: "Dashboard",
              body: "Review activity and tune configuration.",
              cta: canOpenDashboard ? "Open" : "Setup first",
              icon: LayoutGrid,
              requiresDashboardPin: canOpenDashboard,
            },
          ].map((card, index) => (
            <motion.div
              key={card.title}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 + 0.08 * index, duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            >
              {card.requiresDashboardPin ? (
                <button
                  type="button"
                  onClick={onOpenDashboardClick}
                  className="block h-full w-full text-left group"
                >
                  <div className="card-polka flex h-full flex-col rounded-3xl p-7 transition-all duration-300 group-hover:-translate-y-0.5 group-hover:shadow-[0_16px_48px_rgba(30,41,59,0.08)]">
                    <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-primary">
                      <card.icon className="w-6 h-6" strokeWidth={1.8} />
                    </div>
                    <h2 className="text-xl font-semibold text-foreground">{card.title}</h2>
                    <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">{card.body}</p>
                    <span className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-primary">
                      {card.cta} <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </button>
              ) : (
              <Link href={card.href} className="block h-full group">
                <div className="card-polka flex h-full flex-col rounded-3xl p-7 transition-all duration-300 group-hover:-translate-y-0.5 group-hover:shadow-[0_16px_48px_rgba(30,41,59,0.08)]">
                  <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-primary">
                    <card.icon className="w-6 h-6" strokeWidth={1.8} />
                  </div>
                  <h2 className="text-xl font-display font-semibold text-foreground">{card.title}</h2>
                  <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">{card.body}</p>
                  <div className="mt-6 flex items-center text-sm font-semibold text-primary">
                    {card.cta} <ArrowRight className="ml-1.5 h-4 w-4 transition-transform group-hover:translate-x-0.5" strokeWidth={1.8} />
                  </div>
                </div>
              </Link>
              )}
            </motion.div>
          ))}
        </div>
      </div>
    </div>
  );
}
