import { Link } from "wouter";
import { ArrowRight, HeartHandshake, LockKeyhole, LogIn, LogOut, MessageCircle, ShieldCheck, Sparkles, UserPlus } from "lucide-react";
import { MEDICAL_NOTICE_SHORT } from "@shared/legal/medicalNotice";
import { AppLogoLockup, AppLogoMark } from "@/components/AppLogo";
import { Button } from "@/components/ui/button";
import { SectionHeader } from "@/components/refresh/SectionHeader";
import { TalkDemo } from "@/components/refresh/TalkDemo";
import { isLearnAndPlayUiEnabled } from "@/lib/learn-and-play/featureFlag";

export interface HomeRefreshProps {
  user: { name: string } | null;
  isLoading: boolean;
  childCount: number;
  canOpenDashboard: boolean;
  onOpenDashboard: () => void;
  onSignOut: () => void;
}

const TRUST = [
  { title: "Consent first", icon: HeartHandshake, description: "Voice features stay opt-in and child-scoped." },
  { title: "Security by default", icon: LockKeyhole, description: "Recovery flows are rate-limited and short-lived." },
  { title: "Ethical boundaries", icon: ShieldCheck, description: "Supports communication — not diagnosis or crisis care." },
];

/** Front door with uiRefresh on (docs/UI_REFRESH.md, Phase 2). Home keeps all logic; this is presentation. */
export function HomeRefresh({ user, isLoading, childCount, canOpenDashboard, onOpenDashboard, onSignOut }: HomeRefreshProps) {
  const playtimeOn = isLearnAndPlayUiEnabled();
  const areas = [
    { title: "Talk", area: "--area-talk", icon: MessageCircle, description: "A steady board of words your child can tap to be heard. It works from the first minute." },
    {
      title: "Playtime",
      area: "--area-play",
      icon: Sparkles,
      description: playtimeOn ? "Short, calm activities that use the same words." : "Coming later: short, calm activities that use the same words.",
    },
    { title: "Care guidance", area: "--area-guidance", icon: HeartHandshake, description: "Plain next steps for caregivers, from what you log." },
  ];

  return (
    <div className="min-h-screen">
      <section className="bg-[radial-gradient(circle_at_top,_rgba(14,165,233,0.10),_transparent_30%),linear-gradient(180deg,#f8fbff_0%,#f3f6fb_100%)] px-4 pb-14 pt-6 md:pb-20 dark:bg-[radial-gradient(circle_at_top,_rgba(56,189,248,0.15),_transparent_30%),linear-gradient(180deg,#09111c_0%,#0f172a_100%)]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <AppLogoLockup size="md" />
          {!isLoading && (
            <div className="flex items-center gap-3">
              {user ? (
                <>
                  <span className="hidden text-sm font-medium text-muted-foreground sm:inline">{user.name}</span>
                  <Button type="button" variant="outline" onClick={onSignOut}>
                    <LogOut aria-hidden /> Sign out
                  </Button>
                </>
              ) : (
                <>
                  <Button asChild variant="outline">
                    <Link href="/login"><LogIn aria-hidden /> Sign in</Link>
                  </Button>
                  <Button asChild variant="pressable">
                    <Link href="/signup"><UserPlus aria-hidden /> Sign up</Link>
                  </Button>
                </>
              )}
            </div>
          )}
        </div>

        <div className="mx-auto mt-10 grid max-w-6xl items-center gap-10 md:grid-cols-[1.1fr_0.9fr]">
          <div>
            <h1 className="text-[length:var(--type-display-2)] font-bold leading-tight text-foreground md:text-[length:var(--type-display-1)]">
              Every child has something to say
            </h1>
            <p className="mt-5 max-w-xl text-[length:var(--type-body-lg)] leading-8 text-foreground/80">
              Set up communication tools for your child, run a skill assessment, and review caregiver insights — with privacy and consent at the center.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              {user ? (
                <>
                  <Button asChild variant="pressable" size="lg">
                    <Link href="/welcome">Continue setup <ArrowRight aria-hidden /></Link>
                  </Button>
                  <Button type="button" variant="outline" size="lg" onClick={onOpenDashboard}>
                    {canOpenDashboard ? "Open dashboard" : "Finish setup"}
                  </Button>
                </>
              ) : (
                <>
                  <Button asChild variant="pressable" size="lg">
                    <Link href="/signup">Get started <ArrowRight aria-hidden /></Link>
                  </Button>
                  <Button asChild variant="outline" size="lg">
                    <Link href="/login">Sign in</Link>
                  </Button>
                </>
              )}
            </div>
            {user ? (
              <p className="mt-6 text-sm text-muted-foreground">
                Signed in as <span className="font-semibold text-foreground">{user.name}</span>
                {childCount > 0 ? ` · ${childCount} child profile${childCount === 1 ? "" : "s"}` : " · setup will create your first child profile"}
              </p>
            ) : null}
          </div>
          <div className="relative" data-hero-art>
            <AppLogoMark size="lg" title="" className="absolute -left-6 -top-14 z-10 hidden drop-shadow-md md:block" />
            <TalkDemo className="mx-auto max-w-sm" />
          </div>
        </div>
      </section>

      <div className="mx-auto grid max-w-6xl gap-5 px-4 py-14 md:grid-cols-3">
        {areas.map((a) => (
          <div
            key={a.title}
            className="rounded-[var(--radius-card)] border border-border bg-card p-6"
            style={{ borderTop: `6px solid hsl(var(${a.area}))` }}
          >
            <SectionHeader title={a.title} description={a.description} icon={<a.icon className="h-6 w-6" style={{ color: `hsl(var(${a.area}))` }} />} />
          </div>
        ))}
      </div>

      <div className="mx-auto grid max-w-6xl gap-6 px-4 pb-10 md:grid-cols-3">
        {TRUST.map((item) => (
          <div key={item.title} className="flex items-start gap-3">
            <item.icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
            <div>
              <p className="text-sm font-semibold text-foreground">{item.title}</p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">{item.description}</p>
            </div>
          </div>
        ))}
      </div>

      <p className="mx-auto max-w-3xl px-4 pb-12 text-center text-sm text-muted-foreground">{MEDICAL_NOTICE_SHORT}</p>
    </div>
  );
}
