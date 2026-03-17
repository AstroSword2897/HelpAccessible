import { useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { getRecaptchaToken } from "@/lib/recaptcha";
import { RecaptchaV2, getRecaptchaV2Token, resetRecaptchaV2 } from "@/components/RecaptchaV2";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { login } = useAuth();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const recaptchaToken = await getRecaptchaToken("login");
    const recaptchaV2Token = getRecaptchaV2Token();
    login.mutate(
      { email, password, recaptchaToken, recaptchaV2Token },
      {
        onSuccess: () => (window.location.href = "/dashboard"),
        onError: () => resetRecaptchaV2(),
      }
    );
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-muted/30">
      <div className="w-full max-w-md rounded-2xl border bg-card p-8 shadow-lg">
        <h1 className="text-2xl font-display font-bold text-center text-foreground">
          Sign in to AuXel
        </h1>
        <p className="text-center text-muted-foreground mt-2 mb-6 text-sm">
          Enter your email and password to open your caregiver dashboard.
        </p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="email" className="block text-sm font-medium text-foreground mb-1">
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
              className="w-full rounded-xl border-2 border-border bg-background px-4 py-3 placeholder:text-muted-foreground/60"
            />
          </div>
          <div>
            <label htmlFor="password" className="block text-sm font-medium text-foreground mb-1">
              Password
            </label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              placeholder="Enter your password"
              className="w-full rounded-xl border-2 border-border bg-background px-4 py-3 placeholder:text-muted-foreground/60"
            />
          </div>
          <div className="text-xs text-muted-foreground">
            The checkbox below helps us prevent automated sign‑ins. It only takes a second.
          </div>
          <RecaptchaV2 />
          {login.isError && (
            <p className="text-sm text-destructive font-medium" role="alert">
              {login.error?.message}
            </p>
          )}
          <button
            type="submit"
            disabled={login.isPending}
            className="w-full py-3 rounded-xl font-semibold bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-opacity"
          >
            {login.isPending ? "Signing you in…" : "Sign in"}
          </button>
        </form>
        <p className="text-center text-sm text-muted-foreground mt-6">
          Don’t have an account?{" "}
          <Link href="/signup" className="text-primary font-medium hover:underline">
            Sign up — it’s free
          </Link>
        </p>
      </div>
      <Link
        href="/"
        className="mt-6 text-muted-foreground hover:text-foreground text-sm font-medium"
      >
        ← Back to home
      </Link>
    </div>
  );
}
