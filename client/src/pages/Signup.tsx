import { useState } from "react";
import { MEDICAL_NOTICE_SHORT } from "@shared/legal/medicalNotice";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { getRecaptchaToken } from "@/lib/recaptcha";
import { RecaptchaV2, getRecaptchaV2Token, resetRecaptchaV2 } from "@/components/RecaptchaV2";
import { AuthShell } from "@/components/AuthShell";
import { Sparkles, HeartHandshake, ShieldCheck } from "lucide-react";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_POLICY_HINT,
} from "@shared/passwordPolicy";

export default function Signup() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const { signup } = useAuth();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const recaptchaToken = await getRecaptchaToken("signup");
    const recaptchaV2Token = getRecaptchaV2Token();
    signup.mutate(
      { email, password, name: name || undefined, recaptchaToken, recaptchaV2Token },
      {
        onSuccess: () => (window.location.href = "/welcome?setup=1"),
        onError: () => resetRecaptchaV2(),
      }
    );
  };

  return (
    <AuthShell
      eyebrow="Create account"
      title="Start with guided caregiver onboarding"
      description="Create your account, confirm the first child context, and choose whether to begin with the tablet, the assessment, or dashboard setup."
      highlights={[
        {
          title: "A clear first-run path",
          description: "New accounts go through a lightweight welcome flow instead of dropping directly into the dashboard.",
          icon: <Sparkles className="h-5 w-5 text-primary" aria-hidden />,
        },
        {
          title: "Consent-sensitive features stay bounded",
          description: "Voice enrollment remains disabled until a caregiver explicitly enables it for a child profile.",
          icon: <HeartHandshake className="h-5 w-5 text-primary" aria-hidden />,
        },
        {
          title: "Child data remains scoped",
          description: "Profiles, assessments, and logs stay attached to the caregiver account that created or manages them.",
          icon: <ShieldCheck className="h-5 w-5 text-primary" aria-hidden />,
        },
      ]}
    >
      <div className="mx-auto w-full max-w-md">
        <h2 className="text-2xl font-display font-bold text-foreground">Create your AuXel account</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          You’ll confirm your caregiver name, review the first child profile, and pick the best next setup step right after signup.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          <div>
            <label htmlFor="name" className="mb-1 block text-sm font-medium text-foreground">
              Your name <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <input
              id="name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              placeholder="e.g. Alex or Parent"
              className="w-full rounded-2xl border-2 border-border bg-background px-4 py-3 placeholder:text-muted-foreground/60"
            />
          </div>
          <div>
            <label htmlFor="email" className="mb-1 block text-sm font-medium text-foreground">
              Email address
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
              placeholder="you@example.com"
              className="w-full rounded-2xl border-2 border-border bg-background px-4 py-3 placeholder:text-muted-foreground/60"
            />
          </div>
          <div>
            <label htmlFor="password" className="mb-1 block text-sm font-medium text-foreground">
              Password
            </label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={PASSWORD_MIN_LENGTH}
              maxLength={PASSWORD_MAX_LENGTH}
              autoComplete="new-password"
              placeholder={`At least ${PASSWORD_MIN_LENGTH} characters`}
              className="w-full rounded-2xl border-2 border-border bg-background px-4 py-3 placeholder:text-muted-foreground/60"
            />
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              {PASSWORD_POLICY_HINT} Recovery codes expire quickly and we rate-limit reset attempts.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
            By creating an account, you acknowledge you are setting up caregiver-managed support tools for child-specific profiles.
          </div>
          <RecaptchaV2 />
          {signup.isError && (
            <p className="text-sm font-medium text-destructive" role="alert">
              {signup.error?.message}
            </p>
          )}
          <p className="text-xs leading-5 text-muted-foreground">{MEDICAL_NOTICE_SHORT}</p>
          <button
            type="submit"
            disabled={signup.isPending}
            className="w-full rounded-2xl bg-primary py-3 font-semibold text-primary-foreground transition-opacity hover:bg-primary/90 disabled:opacity-50"
          >
            {signup.isPending ? "Creating your account…" : "Create account"}
          </button>
        </form>
      </div>
      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}
