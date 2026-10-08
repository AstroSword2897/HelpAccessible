export const PRONUNCIATION_CATEGORIES = [
  "medical",
  "aac",
  "medication",
  "name",
  "location",
  "general",
] as const;

export type PronunciationCategory = (typeof PRONUNCIATION_CATEGORIES)[number];

export type PronunciationSource = "seed" | "caregiver" | "g2p_cache";

export type PronunciationOverride = {
  id?: number;
  childId?: number | null;
  term: string;
  spoken: string;
  category: PronunciationCategory;
  verified: boolean;
  source: PronunciationSource;
};

/** What storage writes for one override; the caller has already normalised term and spoken. */
export type PronunciationOverrideWrite = {
  childId: number | null;
  term: string;
  spoken: string;
  category: PronunciationCategory;
  verified: boolean;
  source: PronunciationSource;
};

/** One global seed exception. */
export type PronunciationSeed = {
  term: string;
  spoken: string;
  category: PronunciationCategory;
};
