import type { ReactNode } from "react";
import { Link } from "wouter";
import { AppLogoLockup } from "@/components/AppLogo";
import { ShieldCheck, HeartHandshake, LockKeyhole } from "lucide-react";
import { cn } from "@/lib/utils";
import { Mascot } from "@/components/refresh/Mascot";
import { isUiRefreshEnabled } from "@/lib/uiRefreshFlag";

type Highlight = {
  title: string;
  description: string;
  icon?: ReactNode;
};

export function AuthShell({
  eyebrow,
  title,
  description,
  children,
  footer,
  highlights = [],
  className,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  children: ReactNode;
  footer?: ReactNode;
  highlights?: Highlight[];
  className?: string;
}) {
  const fallbackHighlights: Highlight[] = [
    {
      title: "Caregiver-guided setup",
      description: "Onboarding leads you from account setup to tablet, assessment, and dashboard without guesswork.",
      icon: <HeartHandshake className="h-5 w-5 text-primary" aria-hidden />,
    },
    {
      title: "Security by default",
      description: "Recovery codes expire quickly, requests are rate-limited, and sensitive features stay consent-gated.",
      icon: <LockKeyhole className="h-5 w-5 text-primary" aria-hidden />,
    },
    {
      title: "Child-scoped data",
      description: "Profiles, activity, and voice-related features stay attached to the intended child context.",
      icon: <ShieldCheck className="h-5 w-5 text-primary" aria-hidden />,
    },
  ];

  const items = highlights.length ? highlights : fallbackHighlights;
  // UI refresh (docs/UI_REFRESH.md, Phase 2): the caregiver area band and the mascot; forms unchanged.
  const refresh = isUiRefreshEnabled();

  return (
    <div
      data-area={refresh ? "care" : undefined}
      className={refresh ? "min-h-screen bg-[hsl(var(--area-care)/0.22)] px-4 py-8" : "min-h-screen bg-[radial-gradient(circle_at_top,_rgba(14,165,233,0.10),_transparent_30%),linear-gradient(180deg,#f8fbff_0%,#f3f6fb_100%)] px-4 py-8 dark:bg-[radial-gradient(circle_at_top,_rgba(56,189,248,0.15),_transparent_30%),linear-gradient(180deg,#09111c_0%,#0f172a_100%)]"}
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-8 lg:grid lg:grid-cols-[1fr_1.05fr] lg:items-center">
        <section className="rounded-3xl border border-white/60 bg-white/75 p-8 shadow-xl shadow-sky-100/60 backdrop-blur dark:border-white/10 dark:bg-slate-900/70 dark:shadow-sky-950/30">
          <AppLogoLockup subtitle="Caregiver-guided communication support" />
          {eyebrow ? (
            <p className="mt-8 text-xs font-semibold uppercase tracking-[0.22em] text-primary">{eyebrow}</p>
          ) : null}
          <div className="mt-3 flex items-center gap-4">
            {refresh ? <Mascot pose="idle" size={64} className="shrink-0" /> : null}
            <h1 className="text-3xl font-display font-bold text-slate-900 dark:text-slate-50 md:text-4xl">{title}</h1>
          </div>
          <p className="mt-4 max-w-xl text-base leading-7 text-slate-600 dark:text-slate-300">{description}</p>

          <div className="mt-8 grid gap-4">
            {items.map((item) => (
              <div
                key={item.title}
                className="rounded-2xl border border-slate-200/70 bg-white/85 px-4 py-4 shadow-sm dark:border-slate-800 dark:bg-slate-950/70"
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5">{item.icon}</div>
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-50">{item.title}</div>
                    <div className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-300">{item.description}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-8 rounded-2xl border border-sky-100 bg-sky-50/80 px-4 py-4 text-sm text-sky-950 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-100">
            AuXel supports communication and caregiver workflows. It does not replace licensed medical or crisis care.
          </div>
        </section>

        <section
          className={cn(
            "rounded-3xl border border-slate-200/80 bg-card p-8 shadow-xl shadow-slate-200/60 dark:border-slate-800 dark:shadow-black/20",
            className,
          )}
        >
          {children}
          <div className="mt-8 flex flex-col items-center gap-4">
            {footer}
            <Link href="/" className="text-sm font-medium text-muted-foreground hover:text-foreground">
              ← Home
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
