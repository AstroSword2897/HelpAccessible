import { useState, useMemo } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { authApi } from "@shared/routes";
import { passwordMeetsPolicy, PASSWORD_POLICY_HINT, PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from "@shared/passwordPolicy";
import { useToast } from "@/hooks/use-toast";
import { AuthShell } from "@/components/AuthShell";
import { Link2, ShieldCheck, RefreshCw } from "lucide-react";

export default function ResetPassword() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const search = useSearch();
  const token = useMemo(() => new URLSearchParams(search).get("token") ?? "", [search]);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError("Passwords don’t match.");
      return;
    }
    if (!passwordMeetsPolicy(password)) {
      setError(PASSWORD_POLICY_HINT);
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
        toast({
          variant: "destructive",
          title: "Reset failed",
          description: typeof data.message === "string" ? data.message : "Request a new code from forgot password.",
        });
        return;
      }
      toast({
        title: "Password updated",
        description: "Redirecting to sign in — use your new password to access your account.",
      });
      setLocation("/login?reset=success");
    } catch {
      setError("Couldn’t reach the server.");
    } finally {
      setPending(false);
    }
  }

  if (!token) {
    return (
      <AuthShell
        eyebrow="Reset password"
        title="This reset link doesn’t work anymore"
        description="Open the newest reset email we sent, or ask for a new code."
        highlights={[
          {
            title: "Use the newest email",
            description: "Only the most recent reset email will work.",
            icon: <Link2 className="h-5 w-5 text-primary" aria-hidden />,
          },
          {
            title: "Links expire",
            description: "Reset links stop working after a short time, so an old email can’t be used to get in.",
            icon: <ShieldCheck className="h-5 w-5 text-primary" aria-hidden />,
          },
          {
            title: "Start again any time",
            description: "If something looks wrong, ask for a new code instead of using an old email.",
            icon: <RefreshCw className="h-5 w-5 text-primary" aria-hidden />,
          },
        ]}
      >
        <div className="mx-auto w-full max-w-md text-center">
          <h2 className="text-2xl font-display font-bold text-foreground">Invalid link</h2>
          <p className="mt-3 max-w-prose type-support">
            Open the newest reset link in your email, or go back and enter the code we sent you.
          </p>
          <Link
            href="/forgot-password"
            className="mt-6 inline-flex rounded-2xl bg-primary px-6 py-3 font-semibold text-primary-foreground hover:bg-primary/90"
          >
            Restart recovery
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      eyebrow="Reset password"
      title="Choose a new password"
      description="You’re almost done. Pick a new password, then sign in."
      highlights={[
        {
          title: "One last step",
          description: "Choose a new password. We’ll take you back to sign in when it’s saved.",
          icon: <Link2 className="h-5 w-5 text-primary" aria-hidden />,
        },
        {
          title: "Old links stop working",
          description: "An expired link won’t work, so an old email can’t be reused.",
          icon: <ShieldCheck className="h-5 w-5 text-primary" aria-hidden />,
        },
        {
          title: "Link not working?",
          description: "Ask for a new code from the Forgot password page.",
          icon: <RefreshCw className="h-5 w-5 text-primary" aria-hidden />,
        },
      ]}
    >
      <div className="mx-auto w-full max-w-md">
        <h2 className="text-2xl font-display font-bold text-foreground">Create a new password</h2>
        <p className="mt-2 max-w-prose type-support">
          Choose a new password, then sign in again to pick up where you left off.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          <div>
            <label htmlFor="password" className="mb-1 block text-sm font-medium text-foreground">
              New password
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
              className="w-full rounded-2xl border-2 border-border bg-background px-4 py-3 placeholder:text-muted-foreground"
            />
            <p className="mt-1 type-support">{PASSWORD_POLICY_HINT}</p>
          </div>
          <div>
            <label htmlFor="confirm" className="mb-1 block text-sm font-medium text-foreground">
              Confirm password
            </label>
            <input
              id="confirm"
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
              minLength={PASSWORD_MIN_LENGTH}
              maxLength={PASSWORD_MAX_LENGTH}
              autoComplete="new-password"
              className="w-full rounded-2xl border-2 border-border bg-background px-4 py-3 placeholder:text-muted-foreground"
            />
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
            This reset only changes the caregiver password for this account. Child data and consent settings remain untouched.
          </div>
          {error && (
            <p className="type-support font-medium text-destructive" role="alert">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={pending}
            className="w-full rounded-2xl bg-primary py-3 font-semibold text-primary-foreground transition-opacity hover:bg-primary/90 disabled:opacity-50"
          >
            {pending ? "Saving…" : "Save password"}
          </button>
        </form>
      </div>
      <p className="text-center type-support">
        <Link href="/login" className="font-medium text-primary hover:underline">
          Back to sign in
        </Link>
      </p>
    </AuthShell>
  );
}
