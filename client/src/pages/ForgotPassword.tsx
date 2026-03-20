import { useState } from "react";
import { Link } from "wouter";
import { authApi } from "@shared/routes";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const parsed = authApi.forgotPassword.input.safeParse({ email });
      if (!parsed.success) {
        setError(parsed.error.errors[0]?.message ?? "Invalid email");
        setPending(false);
        return;
      }
      const res = await fetch(authApi.forgotPassword.path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setError(typeof data.message === "string" ? data.message : "Something went wrong");
        return;
      }
      setDone(true);
    } catch {
      setError("Couldn’t reach the server.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border bg-card p-8 shadow-lg">
        <h1 className="text-2xl font-display font-bold text-center text-foreground mb-6">
          Forgot password
        </h1>
        {done ? (
          <>
            <p className="text-center text-muted-foreground text-sm">
              If an account exists for that email, you’ll get reset instructions shortly.
            </p>
            <p className="sr-only">
              In local development without email configured, the reset link is printed in the server
              terminal.
            </p>
          </>
        ) : (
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
            {error && (
              <p className="text-sm text-destructive font-medium" role="alert">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={pending}
              className="w-full py-3 rounded-xl font-semibold bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-opacity"
            >
              {pending ? "Sending…" : "Send reset link"}
            </button>
          </form>
        )}
        <p className="text-center text-sm text-muted-foreground mt-6">
          <Link href="/login" className="text-primary font-medium hover:underline">
            Back to sign in
          </Link>
        </p>
      </div>
      <Link
        href="/"
        className="mt-6 text-muted-foreground hover:text-foreground text-sm font-medium"
      >
        ← Home
      </Link>
    </div>
  );
}
