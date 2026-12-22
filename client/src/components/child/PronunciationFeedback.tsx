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
  const defaultTerm =
    g2pTokens[0] ??
    displayText.split(/\s+/).sort((a, b) => b.length - a.length)[0] ??
    "";
  const [term, setTerm] = useState(defaultTerm);
  const [spoken, setSpoken] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tokenOptions = g2pTokens.length > 0 ? g2pTokens : defaultTerm ? [defaultTerm] : [];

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
      <div
        className="w-full max-w-5xl mx-auto rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-4 space-y-3 shadow-sm"
        role="group"
        aria-labelledby="pronunciation-fix-heading"
      >
        <p id="pronunciation-fix-heading" className="text-sm font-semibold text-amber-950">
          How should AuXel say this?
        </p>
        <p className="text-sm text-amber-900/90">
          Spoken phrase: <span className="font-medium text-foreground">&ldquo;{displayText}&rdquo;</span>
        </p>
        {tokenOptions.length > 0 ? (
          <div className="flex flex-wrap gap-2" role="listbox" aria-label="Words to fix">
            {tokenOptions.map((tok) => (
              <button
                key={tok}
                type="button"
                role="option"
                aria-selected={term === tok}
                className={`min-h-11 px-3 py-2 rounded-xl text-sm border ${
                  term === tok
                    ? "bg-amber-200 border-amber-400 font-semibold"
                    : "bg-white border-border"
                }`}
                onClick={() => setTerm(tok)}
              >
                {tok}
              </button>
            ))}
          </div>
        ) : null}
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            className="rounded-xl border bg-white px-3 py-2.5 text-sm min-h-11 flex-1"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Word"
            aria-label="Word to fix"
          />
          <input
            className="rounded-xl border bg-white px-3 py-2.5 text-sm min-h-11 flex-[2]"
            value={spoken}
            onChange={(e) => setSpoken(e.target.value)}
            placeholder="Sounds like (e.g. eh pi nef rin)"
            aria-label="Correct pronunciation spelling"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            className="rounded-xl min-h-11"
            disabled={saving}
            onClick={() => void saveFix()}
          >
            Save pronunciation
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded-xl min-h-11"
            onClick={() => setFixing(false)}
          >
            Back
          </Button>
        </div>
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
      </div>
    );
  }

  return (
    <div className="w-full max-w-5xl mx-auto rounded-2xl border border-border bg-white/95 px-4 py-4 space-y-3 shadow-sm">
      <p className="text-sm text-muted-foreground">
        Did AuXel pronounce this correctly?
        {g2pTokens.length > 0 ? (
          <span className="block mt-1 text-muted-foreground text-xs">
            Flagged words: {g2pTokens.slice(0, 3).join(", ")}
          </span>
        ) : null}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          className="rounded-xl min-h-11"
          onClick={onDismiss}
          aria-label="Yes, pronunciation was correct"
        >
          <Check className="w-4 h-4 mr-1" />
          Yes
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="rounded-xl min-h-11"
          onClick={() => setFixing(true)}
          aria-label="No, fix pronunciation"
        >
          <Pencil className="w-4 h-4 mr-1" />
          Fix
        </Button>
      </div>
    </div>
  );
}
