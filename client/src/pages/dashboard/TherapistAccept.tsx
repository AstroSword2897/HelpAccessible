import { useState } from "react";
import { useLocation } from "wouter";
import { AuthShell } from "@/components/AuthShell";
import { useAuth } from "@/hooks/use-auth";
import { therapistAcceptLoginHref } from "@/lib/safeReturnTo";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_POLICY_HINT,
  passwordMeetsPolicy,
} from "@shared/passwordPolicy";

export default function TherapistAccept() {
  const [, setLocation] = useLocation();
  const params = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  const token = params.get("token") ?? "";

  const [displayName, setDisplayName] = useState("");
  const [displayTitle, setDisplayTitle] = useState("");
  const [organization, setOrganization] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [loading, setLoading] = useState(false);
  const { user } = useAuth();
  const signedInTherapist = user?.role === "therapist";

  // Existing therapist accounts accept while signed in (no password in this form); the server
  // answers LOGIN_REQUIRED / WRONG_ACCOUNT when the link is used without that session.
  const submitAccept = async (body: Record<string, unknown>) => {
    setError(null);
    setNeedsLogin(false);
    setLoading(true);
    try {
      const res = await fetch("/api/therapist/invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ token, ...body }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: { code?: string; message?: string };
        message?: string;
      };
      if (!res.ok) {
        if (json.error?.code === "LOGIN_REQUIRED") {
          setNeedsLogin(true);
          return;
        }
        throw new Error(json.error?.message ?? json.message ?? "Accept failed");
      }
      setLocation("/dashboard/therapist");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Accept failed");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordMeetsPolicy(password)) {
      setError(PASSWORD_POLICY_HINT);
      return;
    }
    await submitAccept({
      displayName: displayName.trim() || undefined,
      displayTitle: displayTitle.trim() || undefined,
      organization: organization.trim() || undefined,
      password,
    });
  };

  if (!token || token.length !== 48) {
    return (
      <AuthShell title="Invalid invite" description="This invitation link is missing or invalid.">
        <p className="text-muted-foreground">Ask the caregiver to send a new invite.</p>
      </AuthShell>
    );
  }

  if (signedInTherapist) {
    return (
      <AuthShell title="Accept therapist invitation" description="Link this child profile to your therapist account.">
        <div className="space-y-4">
          <p className="max-w-prose type-support">
            Signed in as <span className="font-medium text-foreground">{user?.email}</span>. If you accept, you can see this
            child&apos;s summaries but not change them.
          </p>
          {error && <p className="type-support text-destructive">{error}</p>}
          <button
            type="button"
            disabled={loading}
            onClick={() => void submitAccept({})}
            className="w-full rounded-xl bg-primary py-2.5 font-semibold text-primary-foreground disabled:opacity-50"
          >
            {loading ? "Accepting…" : "Accept invitation"}
          </button>
        </div>
      </AuthShell>
    );
  }

  if (needsLogin) {
    return (
      <AuthShell title="Sign in to accept" description="This invitation was sent to an existing therapist account.">
        <div className="space-y-4">
          <p className="max-w-prose type-support">
            You already have an AuXel therapist account. Sign in with it, and you&apos;ll come back here to accept.
          </p>
          <a
            href={therapistAcceptLoginHref(token)}
            className="block w-full rounded-xl bg-primary py-2.5 text-center font-semibold text-primary-foreground"
          >
            Sign in to accept
          </a>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Accept therapist invitation"
      description="Create a read-only therapist account linked to one child profile."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="max-w-prose type-support">
          Create your therapist account to see summaries for the child you were invited to. You can view them but not
          change them. Already have one?{" "}
          <a href={therapistAcceptLoginHref(token)} className="font-medium text-primary underline">
            Sign in to accept
          </a>
          .
        </p>
        <div>
          <label className="text-sm font-medium">Your name</label>
          <input
            className="mt-1 w-full rounded-lg border border-border px-3 py-2"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
          />
        </div>
        <div>
          <label className="text-sm font-medium">Title (e.g. BCBA, OT)</label>
          <input
            className="mt-1 w-full rounded-lg border border-border px-3 py-2"
            value={displayTitle}
            onChange={(e) => setDisplayTitle(e.target.value)}
          />
        </div>
        <div>
          <label className="text-sm font-medium">Organization</label>
          <input
            className="mt-1 w-full rounded-lg border border-border px-3 py-2"
            value={organization}
            onChange={(e) => setOrganization(e.target.value)}
          />
        </div>
        <div>
          <label className="text-sm font-medium">Password</label>
          <input
            type="password"
            className="mt-1 w-full rounded-lg border border-border px-3 py-2"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            required
          />
          <p className="mt-1 type-support">{PASSWORD_POLICY_HINT}</p>
        </div>
        {error && <p className="type-support text-destructive">{error}</p>}
        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-xl bg-primary py-2.5 font-semibold text-primary-foreground disabled:opacity-50"
        >
          {loading ? "Creating account…" : "Accept and sign in"}
        </button>
      </form>
    </AuthShell>
  );
}
