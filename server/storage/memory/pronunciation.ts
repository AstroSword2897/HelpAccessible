/** Pronunciation overrides held by MemoryStorage (tests and no-database mode). */
import type {
  PronunciationOverride,
  PronunciationOverrideWrite,
  PronunciationSeed,
} from "@shared/pronunciation/types";

/** The part of MemoryStorage these functions use. */
type PronunciationMemory = {
  pronunciationOverrides: PronunciationOverride[];
  nextPronunciationOverrideId: number;
};

const sameChild = (row: PronunciationOverride, childId: number | null) =>
  childId == null ? row.childId == null : row.childId === childId;

export async function ensurePronunciationSeeds(store: PronunciationMemory, seeds: readonly PronunciationSeed[]): Promise<void> {
  if (store.pronunciationOverrides.some((r) => r.source === "seed" && r.childId == null)) return;
  store.pronunciationOverrides = [
    ...store.pronunciationOverrides,
    ...seeds.map((item) => ({
      id: store.nextPronunciationOverrideId++,
      childId: null,
      term: item.term.toLowerCase(),
      spoken: item.spoken,
      category: item.category,
      verified: true,
      source: "seed" as const,
    })),
  ];
}

export async function listPronunciationOverrides(store: PronunciationMemory, childId: number | null): Promise<PronunciationOverride[]> {
  const global = store.pronunciationOverrides.filter((r) => r.childId == null);
  if (childId == null) return global.map((r) => ({ ...r }));
  return [...global, ...store.pronunciationOverrides.filter((r) => r.childId === childId)].map((r) => ({ ...r }));
}

export async function upsertPronunciationOverride(
  store: PronunciationMemory,
  write: PronunciationOverrideWrite,
): Promise<PronunciationOverride> {
  const existing = store.pronunciationOverrides.find(
    (r) => sameChild(r, write.childId) && r.term.toLowerCase() === write.term,
  );
  const row: PronunciationOverride = existing
    ? { ...existing, spoken: write.spoken, category: write.category, verified: write.verified, source: write.source }
    : { id: store.nextPronunciationOverrideId++, ...write };
  store.pronunciationOverrides = existing
    ? store.pronunciationOverrides.map((r) => (r === existing ? row : r))
    : [...store.pronunciationOverrides, row];
  return { ...row };
}

export async function deletePronunciationOverride(store: PronunciationMemory, id: number, childId: number): Promise<boolean> {
  const before = store.pronunciationOverrides.length;
  store.pronunciationOverrides = store.pronunciationOverrides.filter((r) => !(r.id === id && r.childId === childId));
  return store.pronunciationOverrides.length < before;
}
