import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { clearLocalAccountData } from "@/lib/clearLocalAccountData";

const CONFIRM_WORD = "DELETE";

async function signOutAfterDeletion(): Promise<void> {
  await clearLocalAccountData();
  // A full load drops every in-memory cache along with the deleted session.
  window.location.replace("/login");
}

type Props = {
  /** What happens once the server has deleted the account. */
  onDeleted?: () => Promise<void> | void;
};

/**
 * S3-3: in-app account deletion. Needs the password and a typed confirmation; says plainly what
 * goes and that it can't be undone. Errors stay on the page and the form stays usable.
 */
export function DeleteAccountSection({ onDeleted = signOutAfterDeletion }: Props) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = password.length > 0 && confirmation === CONFIRM_WORD && !deleting;

  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ password }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string; error?: { message?: string } };
        throw new Error(body.message ?? body.error?.message ?? "Your account could not be deleted. Please try again.");
      }
      await onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Your account could not be deleted. Please try again.");
      setDeleting(false);
    }
  };

  return (
    <section className="rounded-2xl border border-destructive/40 bg-card p-6 shadow-sm" aria-labelledby="delete-account-heading">
      <h2 id="delete-account-heading" className="text-lg font-semibold flex items-center gap-2 mb-2">
        <Trash2 className="w-5 h-5 text-destructive" aria-hidden /> Delete account
      </h2>
      <p className="text-sm text-muted-foreground mb-2">
        This deletes your account, every child profile on it, and everything recorded for them: Talk history,
        activity logs, behaviour notes, care plans, voice samples and settings. It can&apos;t be undone.
      </p>
      <p className="text-sm text-muted-foreground mb-4">
        If you&apos;re a therapist, only your own account and your access are removed; families keep their
        children&apos;s records. Copies in our backups are removed as those backups expire.
      </p>
      <form onSubmit={handleDelete} className="space-y-3 max-w-md">
        <label className="block text-sm font-medium">
          Your password
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded-xl border-2 border-border bg-background px-4 py-2"
          />
        </label>
        <label className="block text-sm font-medium">
          Type {CONFIRM_WORD} to confirm
          <input
            type="text"
            autoComplete="off"
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            className="mt-1 w-full rounded-xl border-2 border-border bg-background px-4 py-2"
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={!ready}
          className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-medium bg-destructive text-destructive-foreground disabled:opacity-50"
        >
          {deleting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Trash2 className="w-4 h-4" aria-hidden />}
          Delete my account
        </button>
      </form>
    </section>
  );
}
