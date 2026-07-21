import { useState } from "react";
import { useLocation } from "wouter";
import { AuthShell } from "@/components/AuthShell";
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
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!passwordMeetsPolicy(password)) {
      setError(PASSWORD_POLICY_HINT);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/therapist/invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          token,
          displayName: displayName.trim() || undefined,
          displayTitle: displayTitle.trim() || undefined,
          organization: organization.trim() || undefined,
          password,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: { message?: string }; message?: string };
      if (!res.ok) {
        throw new Error(json.error?.message ?? json.message ?? "Accept failed");
      }
      setLocation("/dashboard/therapist");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Accept failed");
    } finally {
      setLoading(false);
    }
  };

  if (!token || token.length !== 48) {
    return (
      <AuthShell title="Invalid invite" description="This invitation link is missing or invalid.">
        <p className="text-muted-foreground">Ask the caregiver to send a new invite.</p>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Accept therapist invitation"
      description="Create a read-only therapist account linked to one child profile."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Create your therapist account to view read-only clinical summaries for a linked child.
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
          <p className="mt-1 text-xs text-muted-foreground">{PASSWORD_POLICY_HINT}</p>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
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
