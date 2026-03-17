import { useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { getRecaptchaToken } from "@/lib/recaptcha";
import { RecaptchaV2, getRecaptchaV2Token, resetRecaptchaV2 } from "@/components/RecaptchaV2";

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
        onSuccess: () => (window.location.href = "/dashboard"),
        onError: () => resetRecaptchaV2(),
      }
    );
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-muted/30">
      <div className="w-full max-w-md rounded-2xl border bg-card p-8 shadow-lg">
        <h1 className="text-2xl font-display font-bold text-center text-foreground">
          Create your AuXel account
        </h1>
        <p className="text-center text-muted-foreground mt-2 mb-6 text-sm">
          A few details and you’re in. You can add your first child’s profile right after.
        </p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="name" className="block text-sm font-medium text-foreground mb-1">
              Your name <span className="text-muted-foreground font-normal">(optional)</span>
            </label>
            <input
              id="name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              placeholder="e.g. Alex or Parent"
              className="w-full rounded-xl border-2 border-border bg-background px-4 py-3 placeholder:text-muted-foreground/60"
            />
            <p className="text-xs text-muted-foreground mt-1">
              This is what we’ll show in the app. You can change it anytime in Account.
            </p>
          </div>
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
            <p className="text-xs text-muted-foreground mt-1">
              You’ll use this to sign in. We don’t share it with anyone.
            </p>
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
              minLength={8}
              autoComplete="new-password"
              placeholder="At least 8 characters"
              className="w-full rounded-xl border-2 border-border bg-background px-4 py-3 placeholder:text-muted-foreground/60"
            />
            <p className="text-xs text-muted-foreground mt-1">
              Pick something only you know. We store it securely and never see the actual password.
            </p>
          </div>
          <div className="text-xs text-muted-foreground">
            The checkbox below helps us block fake signups. Just tick it and continue.
          </div>
          <RecaptchaV2 />
          {signup.isError && (
            <p className="text-sm text-destructive font-medium" role="alert">
              {signup.error?.message}
            </p>
          )}
          <button
            type="submit"
            disabled={signup.isPending}
            className="w-full py-3 rounded-xl font-semibold bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-opacity"
          >
            {signup.isPending ? "Creating your account…" : "Create account"}
          </button>
        </form>
        <p className="text-center text-sm text-muted-foreground mt-6">
          Already have an account?{" "}
          <Link href="/login" className="text-primary font-medium hover:underline">
            Sign in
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
