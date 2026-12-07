import { useMemo } from "react";
import { useState } from "react";
import { Link, useSearch } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { getRecaptchaToken } from "@/lib/recaptcha";
import { RecaptchaV2, getRecaptchaV2Token, resetRecaptchaV2 } from "@/components/RecaptchaV2";
import { AuthShell } from "@/components/AuthShell";
import { safeReturnTo } from "@/lib/safeReturnTo";
import { LockKeyhole, ShieldCheck, LifeBuoy } from "lucide-react";

export default function Login() {
  const search = useSearch();
  const fromPasswordReset = useMemo(
    () => new URLSearchParams(search).get("reset") === "success",
    [search],
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { login } = useAuth();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const recaptchaToken = await getRecaptchaToken("login");
    const recaptchaV2Token = getRecaptchaV2Token();
    const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
    const afterLogin =
      params?.get("reset") === "success"
        ? "/dashboard/account"
        : safeReturnTo(params?.get("returnTo")) ?? "/dashboard";
    login.mutate(
      { email, password, recaptchaToken, recaptchaV2Token },
      {
        onSuccess: () => {
          window.location.href = afterLogin;
        },
        onError: () => resetRecaptchaV2(),
      }
    );
  };

  return (
    <AuthShell
      eyebrow="Sign in"
      title="Return to your caregiver workspace"
      description="Open child-specific dashboard, assessment, and configuration tools from one secure sign-in."
      highlights={[
        {
          title: "Protected caregiver access",
          description: "Authentication gates child profiles, telemetry, and voice settings behind your account session.",
          icon: <ShieldCheck className="h-5 w-5 text-primary" aria-hidden />,
        },
        {
          title: "Short recovery path",
          description: "If you need help, password recovery uses short-lived verification codes and safe retry guidance.",
          icon: <LockKeyhole className="h-5 w-5 text-primary" aria-hidden />,
        },
        {
          title: "Need support?",
          description: "Use Care guidance and the dashboard support flows after signing in if you need guided next steps.",
          icon: <LifeBuoy className="h-5 w-5 text-primary" aria-hidden />,
        },
      ]}
    >
      <div className="mx-auto w-full max-w-md">
        <h2 className="text-2xl font-display font-bold text-foreground">Sign in to AuXel</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Sign in as the caregiver responsible for the child profile you want to manage.
        </p>

        {fromPasswordReset && (
          <p
            className="mt-6 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-foreground"
            role="status"
          >
            Password updated. Sign in with your new password to review account and child settings.
          </p>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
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
            <div className="mb-1 flex items-center justify-between gap-3">
              <label htmlFor="password" className="block text-sm font-medium text-foreground">
                Password
              </label>
              <Link href="/forgot-password" className="text-sm font-medium text-primary hover:underline">
                Forgot password?
              </Link>
            </div>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              placeholder="Enter your password"
              className="w-full rounded-2xl border-2 border-border bg-background px-4 py-3 placeholder:text-muted-foreground/60"
            />
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
            Your session unlocks child-scoped settings, activity, and consent-managed voice tools only for profiles linked to your account.
          </div>

          <RecaptchaV2 />
          {login.isError && (
            <p className="text-sm font-medium text-destructive" role="alert">
              {login.error?.message}
            </p>
          )}
          <button
            type="submit"
            disabled={login.isPending}
            className="w-full rounded-2xl bg-primary py-3 font-semibold text-primary-foreground transition-opacity hover:bg-primary/90 disabled:opacity-50"
          >
            {login.isPending ? "Signing you in…" : "Sign in"}
          </button>
        </form>
      </div>
      <p className="text-center text-sm text-muted-foreground">
        Don’t have an account?{" "}
        <Link href="/signup" className="font-medium text-primary hover:underline">
          Sign up
        </Link>
      </p>
    </AuthShell>
  );
}
