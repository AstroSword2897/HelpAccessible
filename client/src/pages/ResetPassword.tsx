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
        title="This recovery link is incomplete or expired"
        description="Open the newest password reset email, or restart with the code-based recovery flow if the link has expired."
        highlights={[
          {
            title: "Use the newest email",
            description: "Only the most recent recovery email is likely to match your active reset attempt.",
            icon: <Link2 className="h-5 w-5 text-primary" aria-hidden />,
          },
          {
            title: "Short-lived recovery",
            description: "Reset links stay time-bounded to reduce the window for misuse.",
            icon: <ShieldCheck className="h-5 w-5 text-primary" aria-hidden />,
          },
          {
            title: "Restart safely",
            description: "If anything looks off, request a new code rather than reusing an old recovery email.",
            icon: <RefreshCw className="h-5 w-5 text-primary" aria-hidden />,
          },
        ]}
      >
        <div className="mx-auto w-full max-w-md text-center">
          <h2 className="text-2xl font-display font-bold text-foreground">Invalid link</h2>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Open the latest link from your email, or complete the verification-code path from forgot password.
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
      title="Finish the secure password reset"
      description="This link-based path matches the same branded recovery experience as the verification-code flow."
      highlights={[
        {
          title: "One clear next step",
          description: "Choose a new password and return to sign in once the update succeeds.",
          icon: <Link2 className="h-5 w-5 text-primary" aria-hidden />,
        },
        {
          title: "Time-bounded recovery",
          description: "Expired or invalid links are rejected so stale recovery emails cannot be reused indefinitely.",
          icon: <ShieldCheck className="h-5 w-5 text-primary" aria-hidden />,
        },
        {
          title: "Safe restart path",
          description: "If this link no longer works, request a fresh recovery code rather than retrying indefinitely.",
          icon: <RefreshCw className="h-5 w-5 text-primary" aria-hidden />,
        },
      ]}
    >
      <div className="mx-auto w-full max-w-md">
        <h2 className="text-2xl font-display font-bold text-foreground">Create a new password</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Save a new password for your caregiver account, then sign back in to continue setup or review child settings.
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
              className="w-full rounded-2xl border-2 border-border bg-background px-4 py-3 placeholder:text-muted-foreground/60"
            />
            <p className="mt-1 text-xs text-muted-foreground">{PASSWORD_POLICY_HINT}</p>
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
              className="w-full rounded-2xl border-2 border-border bg-background px-4 py-3 placeholder:text-muted-foreground/60"
            />
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
            This reset only changes the caregiver password for this account. Child data and consent settings remain untouched.
          </div>
          {error && (
            <p className="text-sm font-medium text-destructive" role="alert">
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
      <p className="text-center text-sm text-muted-foreground">
        <Link href="/login" className="font-medium text-primary hover:underline">
          Back to sign in
        </Link>
      </p>
    </AuthShell>
  );
}
