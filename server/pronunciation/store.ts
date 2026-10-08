/**
 * Pronunciation exception store (global seed + per-child caregiver corrections).
 * Validation and defaults live here; reads and writes go through IStorage (Postgres in
 * DatabaseStorage, an in-memory list in MemoryStorage), like every other table.
 */
import type { PronunciationCategory, PronunciationOverride, PronunciationSource } from "@shared/pronunciation/types";
import { SEED_PRONUNCIATION_EXCEPTIONS } from "@shared/pronunciation/seedExceptions";
import { resetStorageForTests, storage } from "../storage";

const MAX_TERM_LENGTH = 80;
const MAX_SPOKEN_LENGTH = 200;

export async function listPronunciationOverrides(childId?: number | null): Promise<PronunciationOverride[]> {
  await storage.ensurePronunciationSeeds(SEED_PRONUNCIATION_EXCEPTIONS);
  return storage.listPronunciationOverrides(childId ?? null);
}

export async function upsertPronunciationOverride(input: {
  childId: number | null;
  term: string;
  spoken: string;
  category?: PronunciationCategory;
  verified?: boolean;
  source?: PronunciationSource;
}): Promise<PronunciationOverride> {
  await storage.ensurePronunciationSeeds(SEED_PRONUNCIATION_EXCEPTIONS);
  const term = input.term.trim().toLowerCase().slice(0, MAX_TERM_LENGTH);
  const spoken = input.spoken.trim().slice(0, MAX_SPOKEN_LENGTH);
  if (!term || !spoken) throw Object.assign(new Error("term and spoken are required"), { status: 400 });

  return storage.upsertPronunciationOverride({
    childId: input.childId,
    term,
    spoken,
    category: input.category ?? "general",
    verified: input.verified ?? input.source === "caregiver",
    source: input.source ?? "caregiver",
  });
}

export function deletePronunciationOverride(id: number, childId: number): Promise<boolean> {
  return storage.deletePronunciationOverride(id, childId);
}

/** Reset between tests: the overrides live in the test MemoryStorage, so this resets it. */
export function __resetPronunciationStoreForTests(): void {
  resetStorageForTests();
}
