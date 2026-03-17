import { useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { getRecaptchaToken } from "@/lib/recaptcha";
import { RecaptchaV2, getRecaptchaV2Token, resetRecaptchaV2 } from "@/components/RecaptchaV2";
import { PolkaBackground } from "@/components/PolkaBackground";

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
        onSuccess: () => window.location.href = "/dashboard",
        onError: () => resetRecaptchaV2(),
      }
    );
  };

  return (
    <PolkaBackground scrollEffect>
      <div className="min-h-screen flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-sm rounded-2xl border bg-card p-8 shadow-lg">
          <h1 className="text-2xl font-display font-bold text-center mb-6">Create an AuXel account</h1>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="name" className="block text-sm font-medium mb-1">Name (optional)</label>
              <input
                id="name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                className="w-full rounded-xl border-2 border-border bg-background px-4 py-3"
              />
            </div>
            <div>
              <label htmlFor="email" className="block text-sm font-medium mb-1">Email</label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                className="w-full rounded-xl border-2 border-border bg-background px-4 py-3"
              />
            </div>
            <div>
              <label htmlFor="password" className="block text-sm font-medium mb-1">Password (min 8 characters)</label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
                className="w-full rounded-xl border-2 border-border bg-background px-4 py-3"
              />
            </div>
            <RecaptchaV2 />
            {signup.isError && (
              <p className="text-sm text-destructive">{signup.error?.message}</p>
            )}
            <button
              type="submit"
              disabled={signup.isPending}
              className="w-full py-3 rounded-xl font-semibold bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {signup.isPending ? "Creating account…" : "Sign up"}
            </button>
          </form>
          <p className="text-center text-sm text-muted-foreground mt-4">
            Already have an account? <Link href="/login" className="text-primary font-medium hover:underline">Sign in</Link>
          </p>
        </div>
        <Link href="/" className="mt-6 text-muted-foreground hover:text-foreground text-sm">← Back to home</Link>
      </div>
    </PolkaBackground>
  );
}
