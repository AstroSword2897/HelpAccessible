import { useState, useMemo } from "react";
import { Link, useSearch } from "wouter";
import { authApi } from "@shared/routes";

export default function ResetPassword() {
  const search = useSearch();
  const token = useMemo(() => new URLSearchParams(search).get("token") ?? "", [search]);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError("Passwords don’t match.");
      return;
    }
    if (password.length < 8) {
      setError("Use at least 8 characters.");
      return;
    }
    setPending(true);
    try {
      const parsed = authApi.resetPassword.input.safeParse({ token, newPassword: password });
      if (!parsed.success) {
        setError(parsed.error.errors[0]?.message ?? "Invalid request");
        setPending(false);
        return;
      }
      const res = await fetch(authApi.resetPassword.path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setError(typeof data.message === "string" ? data.message : "Reset failed");
        return;
      }
      setDone(true);
    } catch {
      setError("Couldn’t reach the server.");
    } finally {
      setPending(false);
    }
  }

  if (!token) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border bg-card p-8 shadow-lg text-center">
          <h1 className="text-xl font-display font-bold text-foreground mb-2">Invalid link</h1>
          <p className="text-sm text-muted-foreground mb-6">This reset link is missing or incomplete.</p>
          <Link href="/forgot-password" className="text-primary font-medium hover:underline">
            Request a new link
          </Link>
        </div>
        <Link href="/" className="mt-6 text-muted-foreground hover:text-foreground text-sm font-medium">
          ← Home
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border bg-card p-8 shadow-lg">
        <h1 className="text-2xl font-display font-bold text-center text-foreground mb-6">
          New password
        </h1>
        {done ? (
          <p className="text-center text-muted-foreground text-sm mb-4">
            Your password was updated. Sign in with your new password.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="password" className="block text-sm font-medium text-foreground mb-1">
                New password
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
            </div>
            <div>
              <label htmlFor="confirm" className="block text-sm font-medium text-foreground mb-1">
                Confirm password
              </label>
              <input
                id="confirm"
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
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
              {pending ? "Saving…" : "Save password"}
            </button>
          </form>
        )}
        <p className="text-center text-sm text-muted-foreground mt-6">
          <Link href="/login" className="text-primary font-medium hover:underline">
            {done ? "Sign in" : "Back to sign in"}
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
