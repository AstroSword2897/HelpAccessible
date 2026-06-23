import { Link } from "wouter";
import {
  Sparkles,
  BookOpenCheck,
  LayoutGrid,
  ArrowRight,
  LogIn,
  UserPlus,
  LogOut,
  Stethoscope,
  ShieldCheck,
  HeartHandshake,
  LockKeyhole,
} from "lucide-react";
import { AppLogoLockup } from "@/components/AppLogo";
import { motion } from "framer-motion";
import { useAuth } from "@/hooks/use-auth";

export default function Home() {
  const { user, isLoading, logout, children } = useAuth();

  return (
    <div className="min-h-screen px-4 py-6">
      {/* Auth links: top-right */}
      <div className="absolute right-4 top-4 flex items-center gap-3">
        {!isLoading && (
          user ? (
            <>
              <span className="text-slate-600 text-sm font-medium hidden sm:inline">{user.name}</span>
              <button
                type="button"
                onClick={() => logout.mutate(undefined, { onSuccess: () => { window.location.href = "/"; } })}
                className="flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 bg-white/80 text-slate-700 hover:bg-white font-medium text-sm"
              >
                <LogOut className="w-4 h-4" /> Sign out
              </button>
            </>
          ) : (
            <>
              <Link href="/login" className="flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 bg-white/80 text-slate-700 hover:bg-white font-medium text-sm">
                <LogIn className="w-4 h-4" /> Sign in
              </Link>
              <Link href="/signup" className="flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-500 text-white hover:bg-sky-600 font-medium text-sm">
                <UserPlus className="w-4 h-4" /> Sign up
              </Link>
            </>
          )
        )}
      </div>

      <div className="mx-auto flex max-w-6xl flex-col gap-10 pt-16">
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-[2rem] border border-white/70 bg-white/85 px-6 py-10 shadow-xl shadow-sky-100/60 backdrop-blur dark:border-white/10 dark:bg-slate-900/70 dark:shadow-sky-950/30 md:px-10"
        >
          <div className="grid gap-10 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
            <div>
              <AppLogoLockup className="items-start text-left" subtitle="Communication support with caregiver guidance" />
              <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-600 dark:text-slate-300">
                Set up child-specific communication tools, run the skill assessment, and review caregiver insights without losing
                sight of privacy, consent, or medical boundaries.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                {user ? (
                  <>
                    <Link
                      href="/welcome"
                      className="inline-flex items-center gap-2 rounded-2xl bg-primary px-6 py-3 font-semibold text-primary-foreground shadow-lg shadow-primary/20 hover:bg-primary/90"
                    >
                      Continue setup <ArrowRight className="h-4 w-4" />
                    </Link>
                    <Link
                      href="/dashboard"
                      className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white/90 px-6 py-3 font-semibold text-slate-700 hover:bg-white dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-100"
                    >
                      Open dashboard
                    </Link>
                  </>
                ) : (
                  <>
                    <Link
                      href="/signup"
                      className="inline-flex items-center gap-2 rounded-2xl bg-primary px-6 py-3 font-semibold text-primary-foreground shadow-lg shadow-primary/20 hover:bg-primary/90"
                    >
                      Start with onboarding <ArrowRight className="h-4 w-4" />
                    </Link>
                    <Link
                      href="/login"
                      className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white/90 px-6 py-3 font-semibold text-slate-700 hover:bg-white dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-100"
                    >
                      Sign in
                    </Link>
                  </>
                )}
              </div>
              <div className="mt-8 grid gap-3 md:grid-cols-3">
                {[
                  {
                    title: "Consent first",
                    icon: <HeartHandshake className="h-5 w-5 text-primary" />,
                    description: "Voice features stay opt-in and child-scoped.",
                  },
                  {
                    title: "Security by default",
                    icon: <LockKeyhole className="h-5 w-5 text-primary" />,
                    description: "Recovery and account flows are rate-limited and short-lived.",
                  },
                  {
                    title: "Ethical boundaries",
                    icon: <ShieldCheck className="h-5 w-5 text-primary" />,
                    description: "AuXel supports caregivers and communication, not diagnosis or crisis care.",
                  },
                ].map((item) => (
                  <div
                    key={item.title}
                    className="rounded-2xl border border-slate-200/80 bg-white/80 px-4 py-4 shadow-sm dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-50">
                      {item.icon}
                      {item.title}
                    </div>
                    <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{item.description}</p>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-[2rem] border border-sky-100 bg-sky-50/80 p-6 shadow-sm dark:border-sky-900/60 dark:bg-sky-950/20">
              <div className="text-sm font-semibold uppercase tracking-[0.2em] text-primary">
                {user ? "Current account" : "How to get started"}
              </div>
              <div className="mt-4 space-y-4 text-sm leading-7 text-slate-700 dark:text-slate-200">
                {user ? (
                  <>
                    <p>
                      Signed in as <strong>{user.name}</strong>. {children.length ? `You currently have ${children.length} child profile${children.length === 1 ? "" : "s"}.` : "Your first child profile will be created during setup."}
                    </p>
                    <p>
                      The best next step is to confirm child details, choose tablet settings, and decide whether to begin with the
                      tablet, assessment, or dashboard review.
                    </p>
                  </>
                ) : (
                  <>
                    <p>Create your caregiver account, confirm the first child profile, and choose the next best setup step.</p>
                    <p>Password recovery uses short-lived verification codes and does not reveal whether an email exists.</p>
                    <p>Voice cloning stays disabled until a caregiver explicitly enables consent for that child.</p>
                  </>
                )}
              </div>
            </div>
          </div>
        </motion.div>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {[
            {
              href: "/welcome",
              title: "Guided setup",
              body: "Walk through caregiver setup, confirm child details, and choose the best next action without jumping into the deep end.",
              cta: user ? "Continue setup" : "Preview onboarding",
              icon: <Sparkles className="w-10 h-10" strokeWidth={1.8} />,
              accent: "bg-primary text-primary-foreground ring-primary/20",
            },
            {
              href: "/assessment",
              title: "Skill assessment",
              body: "Map support needs across key domains and translate them into recommended tablet complexity.",
              cta: "Start assessment",
              icon: <BookOpenCheck className="w-10 h-10" strokeWidth={1.8} />,
              accent: "bg-secondary text-secondary-foreground ring-secondary/20",
            },
            {
              href: "/dashboard",
              title: "Caregiver dashboard",
              body: "Review child activity, tune configuration, and inspect adaptive or voice-related behavior without losing child context.",
              cta: "Open dashboard",
              icon: <LayoutGrid className="w-10 h-10" strokeWidth={1.8} />,
              accent: "bg-accent text-accent-foreground ring-accent/20",
            },
          ].map((card, index) => (
            <motion.div
              key={card.title}
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.08 * (index + 1) }}
            >
              <Link href={card.href} className="block h-full">
                <div className="card-polka flex h-full flex-col rounded-3xl border border-border/60 p-8 shadow-sm ring-1 ring-black/5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg">
                  <div className={`mb-6 flex h-20 w-20 items-center justify-center rounded-2xl ring-2 ${card.accent}`}>
                    {card.icon}
                  </div>
                  <h2 className="text-2xl font-display font-bold text-slate-800 dark:text-slate-50">{card.title}</h2>
                  <p className="mt-3 flex-1 text-base leading-7 text-slate-600 dark:text-slate-300">{card.body}</p>
                  <div className="mt-8 flex items-center text-lg font-bold text-primary">
                    {card.cta} <ArrowRight className="ml-2 h-5 w-5" strokeWidth={1.8} />
                  </div>
                </div>
              </Link>
            </motion.div>
          ))}
        </div>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.3 }}
          className="rounded-3xl border border-amber-200/80 bg-amber-50/80 px-6 py-5 text-sm leading-7 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-100"
        >
          <div className="flex flex-wrap items-center gap-3 font-semibold">
            <Stethoscope className="h-5 w-5" />
            Diagnose & caregiver support resources
          </div>
          <p className="mt-2">
            Screening notes and resources are available in the Diagnose section, but AuXel does not provide medical diagnosis,
            emergency care, or crisis intervention.
          </p>
          <Link href="/dashboard/diagnose" className="mt-3 inline-flex items-center gap-2 font-semibold text-amber-900 hover:underline dark:text-amber-100">
            Open Diagnose hub <ArrowRight className="h-4 w-4" />
          </Link>
        </motion.div>
      </div>
    </div>
  );
}
