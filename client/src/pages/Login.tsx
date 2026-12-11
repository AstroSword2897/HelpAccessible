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
      title="Welcome back"
      description="Sign in to see how your child is doing and change the tablet’s settings."
      highlights={[
        {
          title: "Only you can see it",
          description: "Your child’s profile, activity and voice settings stay behind your sign-in.",
          icon: <ShieldCheck className="h-5 w-5 text-primary" aria-hidden />,
        },
        {
          title: "Forgot your password?",
          description: "We’ll email you a short code so you can choose a new one.",
          icon: <LockKeyhole className="h-5 w-5 text-primary" aria-hidden />,
        },
        {
          title: "Need support?",
          description: "After you sign in, Care guidance on the dashboard suggests what to try next.",
          icon: <LifeBuoy className="h-5 w-5 text-primary" aria-hidden />,
        },
      ]}
    >
      <div className="mx-auto w-full max-w-md">
        <h2 className="text-2xl font-display font-bold text-foreground">Sign in to AuXel</h2>
        <p className="mt-2 max-w-prose type-support">
          Welcome back. Sign in to pick up where you left off.
        </p>

        {fromPasswordReset && (
          <p
            className="mt-6 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-3 type-body"
            role="status"
          >
            Password updated. Sign in with your new password.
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
              className="w-full rounded-2xl border-2 border-border bg-background px-4 py-3 placeholder:text-muted-foreground"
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
              className="w-full rounded-2xl border-2 border-border bg-background px-4 py-3 placeholder:text-muted-foreground"
            />
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
            Once you sign in, you’ll only see the children linked to your account.
          </div>

          <RecaptchaV2 />
          {login.isError && (
            <p className="type-support font-medium text-destructive" role="alert">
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
      <p className="text-center type-support">
        Don’t have an account?{" "}
        <Link href="/signup" className="font-medium text-primary hover:underline">
          Sign up
        </Link>
      </p>
    </AuthShell>
  );
}
