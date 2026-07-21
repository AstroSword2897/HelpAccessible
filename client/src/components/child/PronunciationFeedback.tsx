import { useState } from "react";
import { api } from "@shared/routes";
import { Button } from "@/components/ui/button";
import { Check, Pencil } from "lucide-react";

type PronunciationFeedbackProps = {
  childId: number;
  displayText: string;
  g2pTokens: string[];
  onDismiss: () => void;
  onSaved?: () => void;
};

/**
 * Post-speak caregiver prompt: confirm pronunciation or save a spoken correction.
 * Only stores exceptions — not every word.
 */
export function PronunciationFeedback({
  childId,
  displayText,
  g2pTokens,
  onDismiss,
  onSaved,
}: PronunciationFeedbackProps) {
  const [fixing, setFixing] = useState(false);
  const [term, setTerm] = useState(g2pTokens[0] ?? displayText.split(/\s+/).find((w) => w.length > 6) ?? "");
  const [spoken, setSpoken] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function saveFix() {
    if (!term.trim() || !spoken.trim()) {
      setError("Enter the word and how it should sound.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(api.pronunciationOverrides.upsert.path, {
        method: api.pronunciationOverrides.upsert.method,
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          childId,
          term: term.trim(),
          spoken: spoken.trim(),
          category: "general",
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message ?? "Could not save");
      }
      onSaved?.();
      onDismiss();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  if (fixing) {
    return (
      <div className="w-full max-w-5xl mx-auto rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 space-y-2 shadow-sm">
        <p className="text-sm font-semibold text-amber-950">How should AuXel say this?</p>
        <div className="flex flex-wrap gap-2">
          <input
            className="rounded-xl border bg-white px-3 py-2 text-sm min-w-[8rem] flex-1"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Word"
            aria-label="Word to fix"
          />
          <input
            className="rounded-xl border bg-white px-3 py-2 text-sm min-w-[12rem] flex-[2]"
            value={spoken}
            onChange={(e) => setSpoken(e.target.value)}
            placeholder="Sounds like (e.g. eh pi nef rin)"
            aria-label="Correct pronunciation"
          />
          <Button type="button" size="sm" className="rounded-xl" disabled={saving} onClick={() => void saveFix()}>
            Save
          </Button>
          <Button type="button" size="sm" variant="outline" className="rounded-xl" onClick={onDismiss}>
            Cancel
          </Button>
        </div>
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
      </div>
    );
  }

  return (
    <div className="w-full max-w-5xl mx-auto rounded-2xl border border-border bg-white/95 px-4 py-2.5 flex flex-wrap items-center gap-2 shadow-sm">
      <p className="flex-1 text-sm text-muted-foreground min-w-[12rem]">
        Did AuXel pronounce this correctly?
        {g2pTokens.length > 0 ? (
          <span className="ml-1 text-foreground/80">({g2pTokens.slice(0, 3).join(", ")})</span>
        ) : null}
      </p>
      <Button type="button" size="sm" variant="outline" className="rounded-xl" onClick={onDismiss}>
        <Check className="w-4 h-4 mr-1" />
        Yes
      </Button>
      <Button type="button" size="sm" className="rounded-xl" onClick={() => setFixing(true)}>
        <Pencil className="w-4 h-4 mr-1" />
        Fix
      </Button>
    </div>
  );
}
