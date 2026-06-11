/** Normalize free-text labels and context tags for consistent comparison keys. */
export function normalizeTag(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 80);
}

/** Alias for antecedent/behavior text normalization. */
export function normalizeLabel(raw: string): string {
  return normalizeTag(raw);
}

export function displayLabel(value: string): string {
  const trimmed = value.trim();
  return trimmed.length > 80 ? `${trimmed.slice(0, 77)}…` : trimmed;
}

/** Parse occurredAt; returns null for missing or unparseable values (never epoch 0). */
export function toMs(value: unknown): number | null {
  if (value == null || value === "") return null;
  const ms = new Date(String(value)).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** Normalize context tags at ingestion — dedupe while preserving order. */
export function normalizeTagsForStorage(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const t = normalizeTag(String(raw));
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}
