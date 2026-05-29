import { useEffect, useMemo, useState } from "react";
import { useSearch } from "wouter";
import { AppLogoLockup } from "@/components/AppLogo";
import { useAuth } from "@/hooks/use-auth";
import { useActiveChild } from "@/hooks/use-active-child";
import { useChildProfile, useUpdateChildProfile } from "@/hooks/use-child-profile";
import { useToast } from "@/hooks/use-toast";
import { authApi } from "@shared/routes";
import { Compass, LayoutGrid, Sparkles, TabletSmartphone, UserRoundCheck, Loader2, ShieldCheck } from "lucide-react";

const ONBOARDING_COMPLETE_KEY = "auxel_onboarding_complete_v1";

type NextAction = "/child" | "/assessment" | "/dashboard/config" | "/dashboard";

export default function Onboarding() {
  const search = useSearch();
  const { user, refetch } = useAuth();
  const { toast } = useToast();
  const { children, activeChildId, activeChild, setActiveChildId } = useActiveChild();
  const { data: profile } = useChildProfile(activeChildId);
  const updateChildProfile = useUpdateChildProfile();
  const [caregiverName, setCaregiverName] = useState("");
  const [childName, setChildName] = useState("");
  const [responsibilityChecked, setResponsibilityChecked] = useState(false);
  const [nextAction, setNextAction] = useState<NextAction>("/dashboard/config");
  const [saving, setSaving] = useState(false);

  const setupMode = useMemo(() => new URLSearchParams(search).get("setup") === "1", [search]);

  useEffect(() => {
    if (user?.name && !caregiverName) setCaregiverName(user.name);
  }, [caregiverName, user?.name]);

  useEffect(() => {
    const nextName = profile?.name ?? activeChild?.name ?? "";
    if (nextName && !childName) setChildName(nextName);
  }, [activeChild?.name, childName, profile?.name]);

  async function ensureChildProfile(): Promise<number> {
    if (activeChildId) return activeChildId;

    const desiredName = childName.trim();
    if (!desiredName) {
      throw new Error("Add the first child name before continuing.");
    }

    const res = await fetch(authApi.createChild.path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ name: desiredName }),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: number; message?: string };
    if (!res.ok || typeof body.id !== "number") {
      throw new Error(body.message ?? "Could not create the first child profile.");
    }
    setActiveChildId(body.id);
    await refetch();
    return body.id;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!responsibilityChecked) {
      toast({
        variant: "destructive",
        title: "Confirm caregiver responsibility",
        description: "Please acknowledge the child-data and consent notice before continuing.",
      });
      return;
    }

    setSaving(true);
    try {
      const desiredCaregiverName = caregiverName.trim();
      if (desiredCaregiverName && desiredCaregiverName !== (user?.name ?? "")) {
        const res = await fetch(authApi.updateProfile.path, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ name: desiredCaregiverName }),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { message?: string };
          throw new Error(body.message ?? "Could not update your caregiver name.");
        }
      }

      const childId = await ensureChildProfile();
      const desiredChildName = childName.trim();
      const currentChildName = profile?.name ?? activeChild?.name ?? "";
      if (desiredChildName && desiredChildName !== currentChildName) {
        await updateChildProfile.mutateAsync({
          childId,
          name: desiredChildName,
        });
      }

      window.localStorage.setItem(ONBOARDING_COMPLETE_KEY, "1");
      await refetch();
      toast({
        title: "Setup saved",
        description: "Your caregiver onboarding is complete. We’re taking you to the next step.",
      });
      window.location.href = nextAction;
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Couldn’t finish setup",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(14,165,233,0.10),_transparent_32%),linear-gradient(180deg,#f8fbff_0%,#eef4fb_100%)] px-4 py-8 dark:bg-[radial-gradient(circle_at_top,_rgba(56,189,248,0.16),_transparent_32%),linear-gradient(180deg,#09111c_0%,#0f172a_100%)]">
      <div className="mx-auto max-w-6xl">
        <div className="grid gap-8 lg:grid-cols-[0.95fr_1.05fr] lg:items-start">
          <section className="rounded-[2rem] border border-white/60 bg-white/75 p-8 shadow-xl shadow-sky-100/60 backdrop-blur dark:border-white/10 dark:bg-slate-900/70 dark:shadow-sky-950/30">
            <AppLogoLockup subtitle="Guided caregiver onboarding" className="items-start text-left" />
            <p className="mt-8 text-xs font-semibold uppercase tracking-[0.22em] text-primary">
              {setupMode ? "Welcome to AuXel" : "Finish your setup"}
            </p>
            <h1 className="mt-3 text-3xl font-display font-bold text-slate-900 dark:text-slate-50">
              {setupMode ? "Start with a clear first-run path" : "Review your caregiver context before diving in"}
            </h1>
            <p className="mt-4 max-w-xl text-base leading-7 text-slate-600 dark:text-slate-300">
              Confirm the caregiver name, make sure the first child profile looks right, and choose the most helpful next step:
              the tablet, the assessment, or the dashboard.
            </p>

            <div className="mt-8 grid gap-4">
              {[
                {
                  title: "1. Confirm identity",
                  description: "Check the name you want to use inside the caregiver workspace.",
                  icon: <UserRoundCheck className="h-5 w-5 text-primary" aria-hidden />,
                },
                {
                  title: "2. Confirm child context",
                  description: "Child settings, activity, and voice features should stay tied to the correct child profile.",
                  icon: <ShieldCheck className="h-5 w-5 text-primary" aria-hidden />,
                },
                {
                  title: "3. Pick the best next step",
                  description: "Choose configuration, assessment, the child tablet, or the dashboard overview based on what you need first.",
                  icon: <Compass className="h-5 w-5 text-primary" aria-hidden />,
                },
              ].map((item) => (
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

            <div className="mt-8 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-4 text-sm text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100">
              AuXel helps caregivers manage communication support. It does not replace licensed medical evaluation, emergency, or
              crisis services.
            </div>
          </section>

          <section className="rounded-[2rem] border border-slate-200/80 bg-card p-8 shadow-xl shadow-slate-200/60 dark:border-slate-800 dark:shadow-black/20">
            <form onSubmit={handleSubmit} className="space-y-8">
              <div>
                <h2 className="text-2xl font-display font-bold text-foreground">
                  Welcome{user?.name ? `, ${user.name}` : ""}.
                </h2>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  This lightweight setup keeps your first-run experience intentional instead of sending you straight into a blank dashboard.
                </p>
              </div>

              <div className="grid gap-5 md:grid-cols-2">
                <div className="rounded-3xl border border-border/70 bg-background p-5">
                  <label htmlFor="caregiver-name" className="block text-sm font-medium text-foreground">
                    Caregiver display name
                  </label>
                  <input
                    id="caregiver-name"
                    type="text"
                    value={caregiverName}
                    onChange={(e) => setCaregiverName(e.target.value)}
                    placeholder="e.g. Alex or Parent"
                    className="mt-2 w-full rounded-2xl border-2 border-border bg-card px-4 py-3 placeholder:text-muted-foreground/60"
                  />
                  <p className="mt-2 text-xs leading-5 text-muted-foreground">
                    This is how the app addresses you in the caregiver workspace.
                  </p>
                </div>

                <div className="rounded-3xl border border-border/70 bg-background p-5">
                  <label htmlFor="child-name" className="block text-sm font-medium text-foreground">
                    {children.length ? "Primary child profile name" : "First child profile name"}
                  </label>
                  <input
                    id="child-name"
                    type="text"
                    value={childName}
                    onChange={(e) => setChildName(e.target.value)}
                    placeholder="Child name"
                    className="mt-2 w-full rounded-2xl border-2 border-border bg-card px-4 py-3 placeholder:text-muted-foreground/60"
                  />
                  <p className="mt-2 text-xs leading-5 text-muted-foreground">
                    {children.length
                      ? "This profile becomes the active child context used across the dashboard, assessment, and tablet."
                      : "We’ll create the first child profile using this name before taking you to the next step."}
                  </p>
                </div>
              </div>

              <div>
                <h3 className="text-lg font-semibold text-foreground">What do you want to do first?</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Pick the next screen that will be most useful right now. You can reach the others from navigation afterward.
                </p>
                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  {[
                    {
                      value: "/dashboard/config",
                      title: "Configure the tablet",
                      description: "Theme, complexity, communication buttons, and voice preferences.",
                      icon: <Sparkles className="h-5 w-5 text-primary" aria-hidden />,
                    },
                    {
                      value: "/assessment",
                      title: "Run the skill assessment",
                      description: "Map support needs before changing tablet complexity.",
                      icon: <Compass className="h-5 w-5 text-primary" aria-hidden />,
                    },
                    {
                      value: "/child",
                      title: "Open the child tablet",
                      description: "Try the communication board right away.",
                      icon: <TabletSmartphone className="h-5 w-5 text-primary" aria-hidden />,
                    },
                    {
                      value: "/dashboard",
                      title: "Review the dashboard",
                      description: "See the caregiver overview and available follow-up actions.",
                      icon: <LayoutGrid className="h-5 w-5 text-primary" aria-hidden />,
                    },
                  ].map((option) => (
                    <label
                      key={option.value}
                      className={`cursor-pointer rounded-3xl border p-5 transition-all ${
                        nextAction === option.value
                          ? "border-primary bg-primary/5 ring-2 ring-primary/15"
                          : "border-border/70 bg-background hover:border-primary/40"
                      }`}
                    >
                      <input
                        type="radio"
                        name="next-action"
                        value={option.value}
                        checked={nextAction === option.value}
                        onChange={() => setNextAction(option.value as NextAction)}
                        className="sr-only"
                      />
                      <div className="flex items-start gap-3">
                        <div className="rounded-xl bg-primary/10 p-2">{option.icon}</div>
                        <div>
                          <div className="font-semibold text-foreground">{option.title}</div>
                          <div className="mt-1 text-sm leading-6 text-muted-foreground">{option.description}</div>
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              <div className="rounded-3xl border border-slate-200 bg-slate-50/80 p-5 dark:border-slate-800 dark:bg-slate-950/60">
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={responsibilityChecked}
                    onChange={(e) => setResponsibilityChecked(e.target.checked)}
                    className="mt-1 h-5 w-5 rounded border-border accent-primary"
                  />
                  <span className="text-sm leading-6 text-slate-700 dark:text-slate-200">
                    I understand that child data is caregiver-managed, voice enrollment requires caregiver consent, and AuXel is not a
                    substitute for licensed medical or emergency care.
                  </span>
                </label>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="submit"
                  disabled={saving || updateChildProfile.isPending}
                  className="inline-flex items-center gap-2 rounded-2xl bg-primary px-6 py-3 font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  {saving || updateChildProfile.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Save and continue
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!responsibilityChecked) {
                      toast({
                        variant: "destructive",
                        title: "Confirm caregiver responsibility",
                        description: "Please acknowledge the consent notice before skipping.",
                      });
                      return;
                    }

                    setSaving(true);
                    try {
                      // Even when skipping, we need at least one child profile so the main app isn't blank.
                      await ensureChildProfile();
                      window.localStorage.setItem(ONBOARDING_COMPLETE_KEY, "1");
                      await refetch();
                      toast({
                        title: "Setup saved",
                        description: "You can finish details anytime from your dashboard.",
                      });
                      window.location.href = "/dashboard";
                    } catch (err) {
                      toast({
                        variant: "destructive",
                        title: "Couldn’t skip for now",
                        description: err instanceof Error ? err.message : "Please try again.",
                      });
                    } finally {
                      setSaving(false);
                    }
                  }}
                  disabled={saving || updateChildProfile.isPending}
                  className="rounded-2xl border border-border px-6 py-3 font-medium text-foreground hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Skip for now
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
