import { useEffect, useMemo, useRef, useState } from "react";
import { MEDICAL_NOTICE_ACKNOWLEDGEMENT } from "@shared/legal/medicalNotice";
import { MedicalNotice } from "@/components/legal/MedicalNotice";
import { useSearch } from "wouter";
import { AppLogoLockup } from "@/components/AppLogo";
import { useAuth } from "@/hooks/use-auth";
import { useActiveChild } from "@/hooks/use-active-child";
import { useChildProfile, useUpdateChildProfile } from "@/hooks/use-child-profile";
import { useToast } from "@/hooks/use-toast";
import { authApi } from "@shared/routes";
import { ChevronDown, Loader2, TabletSmartphone } from "lucide-react";
import { ProgressSteps } from "@/components/refresh/ProgressSteps";
import { isUiRefreshEnabled } from "@/lib/uiRefreshFlag";


type NextAction = "/child" | "/assessment" | "/dashboard/config" | "/dashboard";
type Look = "calm" | "standard";

const LOOKS: Array<{ value: Look; title: string; description: string }> = [
  { value: "calm", title: "Calm", description: "Still screens. A press changes colour only." },
  { value: "standard", title: "Standard", description: "Gentle movement when a button is pressed." },
];

const NEXT_OPTIONS: Array<{ value: NextAction; title: string }> = [
  { value: "/child", title: "Open child tablet" },
  { value: "/assessment", title: "Run skill assessment" },
  { value: "/dashboard/config", title: "Configure tablet" },
  { value: "/dashboard", title: "Go to dashboard" },
];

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
  const [nextAction, setNextAction] = useState<NextAction>("/child");
  const [showMoreDestinations, setShowMoreDestinations] = useState(false);
  const [saving, setSaving] = useState(false);
  // UI refresh (docs/UI_REFRESH.md, Phase 2): the caregiver chooses the look; saved as the profile theme.
  const refresh = isUiRefreshEnabled();
  const [look, setLook] = useState<Look | null>(null);
  const caregiverNameSeeded = useRef(false);
  const childNameSeeded = useRef(false);

  const setupMode = useMemo(() => new URLSearchParams(search).get("setup") === "1", [search]);

  // Seed once from auth/profile. Do not re-fill when the user clears the field to rewrite it.
  useEffect(() => {
    if (caregiverNameSeeded.current || !user?.name) return;
    setCaregiverName(user.name);
    caregiverNameSeeded.current = true;
  }, [user?.name]);

  useEffect(() => {
    if (childNameSeeded.current) return;
    const nextName = profile?.name ?? activeChild?.name ?? "";
    if (!nextName) return;
    setChildName(nextName);
    childNameSeeded.current = true;
  }, [activeChild?.name, profile?.name]);

  async function ensureChildProfile(): Promise<number> {
    if (activeChildId) return activeChildId;

    const desiredName = childName.trim();
    if (!desiredName) {
      throw new Error("Enter your child's name to continue.");
    }

    const res = await fetch(authApi.createChild.path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ name: desiredName }),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: number; message?: string };
    if (!res.ok || typeof body.id !== "number") {
      throw new Error(body.message ?? "Could not create the child profile.");
    }
    setActiveChildId(body.id);
    await refetch();
    return body.id;
  }

  async function finishSetup(destination: NextAction) {
    if (!responsibilityChecked) {
      toast({
        variant: "destructive",
        title: "Please confirm",
        description: "Check the consent box to continue.",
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
          throw new Error(body.message ?? "Could not update your name.");
        }
      }

      const childId = await ensureChildProfile();
      const themeChange = refresh && look !== null && look !== currentLook ? { theme: look === "calm" ? "calm" : "playful" } : {};
      const desiredChildName = childName.trim();
      const currentChildName = profile?.name ?? activeChild?.name ?? "";
      // D-1: the server records setup (named + responsibility confirmed); nothing is decided in the browser.
      await updateChildProfile.mutateAsync({
        childId,
        ...(desiredChildName && desiredChildName !== currentChildName ? { name: desiredChildName } : {}),
        ...themeChange,
        acknowledgeSetup: true,
      });
      await refetch();
      window.location.href = destination;
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Setup not saved",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setSaving(false);
    }
  }

  const currentLook: Look = profile?.theme === "calm" ? "calm" : "standard";
  const selectedLook = look ?? currentLook;
  const setupStep = !childName.trim() ? 1 : responsibilityChecked ? 3 : 2;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await finishSetup(nextAction);
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(14,165,233,0.10),_transparent_32%),linear-gradient(180deg,#f8fbff_0%,#eef4fb_100%)] px-4 py-10 dark:bg-[radial-gradient(circle_at_top,_rgba(56,189,248,0.16),_transparent_32%),linear-gradient(180deg,#09111c_0%,#0f172a_100%)]">
      <div className="mx-auto max-w-lg">
        <AppLogoLockup
          subtitle={setupMode ? "Welcome" : "Quick setup"}
          className="items-center text-center"
        />

        <section className="mt-10 rounded-[2rem] border border-slate-200/80 bg-card p-8 shadow-xl shadow-slate-200/50 dark:border-slate-800 dark:shadow-black/20">
          <h1 className="text-center text-2xl font-display font-bold text-foreground">
            Name your child, then open the tablet
          </h1>
          <p className="mt-2 text-center text-sm text-muted-foreground">
            Talk works right away. Assessment unlocks lessons later.
          </p>

          <form onSubmit={handleSubmit} className="mt-8 space-y-6">
            {refresh ? <ProgressSteps current={setupStep} total={3} label="Setup progress" /> : null}
            {refresh ? <h2 className="text-lg font-bold text-foreground">1. Names</h2> : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="caregiver-name" className="block text-sm font-medium text-foreground">
                  Your name
                </label>
                <input
                  id="caregiver-name"
                  type="text"
                  value={caregiverName}
                  onChange={(e) => setCaregiverName(e.target.value)}
                  placeholder="Caregiver"
                  className="mt-1.5 w-full rounded-2xl border-2 border-border bg-background px-4 py-3"
                />
              </div>
              <div>
                <label htmlFor="child-name" className="block text-sm font-medium text-foreground">
                  Child&apos;s name
                </label>
                <input
                  id="child-name"
                  type="text"
                  value={childName}
                  onChange={(e) => setChildName(e.target.value)}
                  placeholder="Child"
                  required
                  className="mt-1.5 w-full rounded-2xl border-2 border-border bg-background px-4 py-3"
                />
              </div>
            </div>

            {refresh ? (
              <fieldset className="space-y-2">
                <legend className="text-lg font-bold text-foreground">
                  <h2>2. Choose a look</h2>
                </legend>
                <p className="text-sm text-muted-foreground">You can change this later in Configuration.</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {LOOKS.map((option) => (
                    <label
                      key={option.value}
                      className={`flex cursor-pointer items-start gap-3 rounded-2xl border-2 px-4 py-3 ${
                        selectedLook === option.value ? "border-primary bg-primary/5" : "border-border"
                      }`}
                    >
                      <input
                        type="radio"
                        name="look"
                        value={option.value}
                        checked={selectedLook === option.value}
                        onChange={() => setLook(option.value)}
                        className="mt-1 h-5 w-5 accent-primary"
                      />
                      <span>
                        <span className="block font-semibold text-foreground">{option.title}</span>
                        <span className="block text-sm text-muted-foreground">{option.description}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}
            {refresh ? <h2 className="text-lg font-bold text-foreground">3. Confirm and open</h2> : null}
            <label className="flex items-start gap-3 rounded-2xl border border-border/70 bg-muted/30 px-4 py-3">
              <input
                type="checkbox"
                checked={responsibilityChecked}
                onChange={(e) => setResponsibilityChecked(e.target.checked)}
                className="mt-0.5 h-5 w-5 rounded accent-primary"
              />
              <span className="text-sm text-foreground">
                {MEDICAL_NOTICE_ACKNOWLEDGEMENT}
              </span>
            </label>

            <button
              type="submit"
              disabled={saving || updateChildProfile.isPending}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-primary px-6 py-4 text-lg font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {saving || updateChildProfile.isPending ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
              ) : (
                <TabletSmartphone className="h-5 w-5" aria-hidden />
              )}
              Open child tablet
            </button>

            <div className="text-center">
              <button
                type="button"
                onClick={() => setShowMoreDestinations((v) => !v)}
                className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground"
              >
                Other destinations
                <ChevronDown
                  className={`h-4 w-4 transition-transform ${showMoreDestinations ? "rotate-180" : ""}`}
                  aria-hidden
                />
              </button>
            </div>

            {showMoreDestinations && (
              <div className="grid gap-2">
                {NEXT_OPTIONS.filter((o) => o.value !== "/child").map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      setNextAction(option.value);
                      void finishSetup(option.value);
                    }}
                    //PAGEDISPLAY
                    className={`rounded-xl border px-4 py-3 text-left text-sm font-medium transition-colors ${
                      nextAction === option.value
                        ? "border-primary bg-primary/5 text-foreground"
                        : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground"
                    }`}
                  >
                    {option.title}
                  </button>
                ))}

                <button
                  type="button"
                  onClick={async () => {
                    // D-1: skipping details still needs the responsibility confirmation, like Continue.
                    if (!responsibilityChecked) {
                      toast({ variant: "destructive", title: "Please confirm", description: "Check the consent box to continue." });
                      return;
                    }
                    setSaving(true);
                    try {
                      // Even when skipping, we need at least one child profile so the main app isn't blank.
                      const childId = await ensureChildProfile();
                      await updateChildProfile.mutateAsync({ childId, acknowledgeSetup: true });
                      await refetch();
                      // Shown only after the server saved it; says what was saved, nothing more.
                      toast({
                        title: "Child added",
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
            )}
          </form>

          <details className="mt-6 text-xs text-muted-foreground">
            <summary className="cursor-pointer font-medium text-foreground">Privacy &amp; medical notice</summary>
            <p className="mt-2 leading-5">
              Child data is caregiver-managed. Voice cloning requires explicit consent in Configuration.
            </p>
            <div className="mt-2">
              <MedicalNotice />
            </div>
          </details>
        </section>
      </div>
    </div>
  );
}
