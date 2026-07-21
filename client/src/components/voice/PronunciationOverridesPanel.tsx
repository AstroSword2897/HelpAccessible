import { useCallback, useEffect, useState } from "react";
import { api } from "@shared/routes";
import { PRONUNCIATION_CATEGORIES, type PronunciationCategory } from "@shared/pronunciation/types";
import { Button } from "@/components/ui/button";
import { Trash2 } from "lucide-react";

type OverrideRow = {
  id?: number;
  childId?: number | null;
  term: string;
  spoken: string;
  category: string;
  verified: boolean;
  source: string;
};

type PronunciationOverridesPanelProps = {
  childId: number;
};

export function PronunciationOverridesPanel({ childId }: PronunciationOverridesPanelProps) {
  const [rows, setRows] = useState<OverrideRow[]>([]);
  const [term, setTerm] = useState("");
  const [spoken, setSpoken] = useState("");
  const [category, setCategory] = useState<PronunciationCategory>("general");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = `?${new URLSearchParams({ childId: String(childId) }).toString()}`;
      const res = await fetch(`${api.pronunciationOverrides.list.path}${qs}`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Could not load pronunciations");
      const body = (await res.json()) as OverrideRow[];
      setRows(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Load failed");
    } finally {
      setLoading(false);
    }
  }, [childId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function addOverride() {
    if (!term.trim() || !spoken.trim()) return;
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
          category,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message ?? "Save failed");
      }
      setTerm("");
      setSpoken("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    }
  }

  async function removeRow(id: number) {
    const qs = `?${new URLSearchParams({ childId: String(childId) }).toString()}`;
    const res = await fetch(
      `${api.pronunciationOverrides.remove.path.replace(":id", String(id))}${qs}`,
      { method: "DELETE", credentials: "include" },
    );
    if (res.ok) await refresh();
  }

  const childRows = rows.filter((r) => r.childId === childId);
  const seedRows = rows.filter((r) => r.childId == null);

  return (
    <div className="rounded-xl border border-border bg-background/80 p-4 space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-foreground">Pronunciation exceptions</h3>
        <p className="text-xs text-muted-foreground mt-1">
          Only store words TTS gets wrong. Everything else uses automatic pronunciation (G2P). Seed medical terms are shared; your fixes are per-child.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <input
          className="rounded-xl border px-3 py-2 text-sm flex-1 min-w-[7rem]"
          placeholder="Word"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        <input
          className="rounded-xl border px-3 py-2 text-sm flex-[2] min-w-[10rem]"
          placeholder="Sounds like"
          value={spoken}
          onChange={(e) => setSpoken(e.target.value)}
        />
        <select
          className="rounded-xl border px-3 py-2 text-sm"
          value={category}
          onChange={(e) => setCategory(e.target.value as PronunciationCategory)}
        >
          {PRONUNCIATION_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <Button type="button" size="sm" className="rounded-xl" onClick={() => void addOverride()}>
          Add fix
        </Button>
      </div>

      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      {loading ? <p className="text-xs text-muted-foreground">Loading…</p> : null}

      {childRows.length > 0 ? (
        <ul className="space-y-1.5 max-h-40 overflow-y-auto">
          {childRows.map((r) => (
            <li
              key={r.id ?? r.term}
              className="flex items-center gap-2 text-sm rounded-lg border border-border px-3 py-1.5"
            >
              <span className="font-medium">{r.term}</span>
              <span className="text-muted-foreground flex-1 truncate">→ {r.spoken}</span>
              <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{r.category}</span>
              {r.id != null ? (
                <button
                  type="button"
                  className="p-1 rounded-md hover:bg-muted"
                  aria-label={`Delete ${r.term}`}
                  onClick={() => void removeRow(r.id!)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">No caregiver corrections yet for this child.</p>
      )}

      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer font-medium">Shared seed exceptions ({seedRows.length})</summary>
        <ul className="mt-2 space-y-1 max-h-28 overflow-y-auto">
          {seedRows.slice(0, 40).map((r) => (
            <li key={`seed-${r.term}`}>
              <span className="text-foreground">{r.term}</span> → {r.spoken}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
