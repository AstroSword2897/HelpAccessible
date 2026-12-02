import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { DELETION_CONSEQUENCES, type DeletingRole } from "./deletionConsequences";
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
  /** Whose account this is: the "Are you sure?" step lists what deleting means for that role. */
  role?: DeletingRole;
};

/**
 * S3-3: in-app account deletion. Needs the password and a typed confirmation, then an "Are you sure?" step that lists
 * what will happen for this role (docs/legal/MEDICAL_NOTICE_AND_DELETION.md §1.2); only its "Yes" deletes. Errors
 * stay on the page and the form stays usable.
 */
export function DeleteAccountSection({ onDeleted = signOutAfterDeletion, role = "caregiver" }: Props) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const keepButton = useRef<HTMLButtonElement>(null);
  const ready = password.length > 0 && confirmation === CONFIRM_WORD && !deleting;

  // The safe choice has focus when the step opens, so Enter or Space never deletes by accident.
  useEffect(() => {
    if (confirming) keepButton.current?.focus();
  }, [confirming]);

  const askToConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setError(null);
    setConfirming(true);
  };

  const handleDelete = async () => {
    if (!ready) return;
    setConfirming(false);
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
        If you&apos;re a therapist, your account and your access are removed; families keep their children&apos;s
        records, but the reviews you wrote for them are deleted too. Copies in our backups are removed as those backups
        expire. You&apos;ll be asked to confirm before anything is deleted.
      </p>
      <form onSubmit={askToConfirm} className="space-y-3 max-w-md">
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
      {confirming ? (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-confirm-heading"
          aria-describedby="delete-confirm-list"
          className="mt-4 max-w-xl rounded-2xl border-2 border-destructive/60 bg-destructive/5 p-5"
          onKeyDown={(e) => {
            if (e.key === "Escape") setConfirming(false);
          }}
        >
          <h3 id="delete-confirm-heading" className="flex items-center gap-2 text-base font-semibold text-foreground">
            <AlertTriangle className="h-5 w-5 text-destructive" aria-hidden />
            Are you sure?
          </h3>
          <p className="mt-1 text-sm text-foreground">If you delete your account, this is what happens:</p>
          <ul id="delete-confirm-list" className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-foreground">
            {DELETION_CONSEQUENCES[role].map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              ref={keepButton}
              type="button"
              onClick={() => setConfirming(false)}
              className="inline-flex min-h-11 items-center rounded-xl border-2 border-border bg-background px-5 py-2 font-medium text-foreground"
            >
              Keep my account
            </button>
            <button
              type="button"
              onClick={() => void handleDelete()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-destructive px-5 py-2 font-medium text-destructive-foreground"
            >
              <Trash2 className="h-4 w-4" aria-hidden />
              Yes, delete my account
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
