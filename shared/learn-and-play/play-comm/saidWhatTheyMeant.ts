/**
 * Isolated “Said What They Meant” ratings.
 * Never blended into GR, SDI, LPI, or any composite score.
 */

export const SAID_WHAT_THEY_MEANT_STORAGE_SUFFIX = "said_what_they_meant" as const;

export const SAID_WHAT_THEY_MEANT_VALUES = ["yes", "partly", "not_this_time"] as const;
export type SaidWhatTheyMeantValue = (typeof SAID_WHAT_THEY_MEANT_VALUES)[number];

export interface SaidWhatTheyMeantRating {
  id: string;
  childId: number;
  value: SaidWhatTheyMeantValue;
  ratedAt: string;
}

export const SAID_WHAT_THEY_MEANT_COMPOSITE_BLOCKLIST = ["GR", "SDI", "LPI", "DCS", "CI", "CS"] as const;

export function isSaidWhatTheyMeantValue(value: unknown): value is SaidWhatTheyMeantValue {
  return SAID_WHAT_THEY_MEANT_VALUES.includes(value as SaidWhatTheyMeantValue);
}

/** Ratings must never be passed into composite scoring functions. */
export function assertSaidWhatTheyMeantIsolated(input: {
  ratings?: readonly SaidWhatTheyMeantRating[];
  compositeInputs?: Readonly<Record<string, unknown>>;
}): void {
  const composites = input.compositeInputs ?? {};
  for (const key of Object.keys(composites)) {
    if (key.toLowerCase().includes("said") || key.toLowerCase().includes("meant")) {
      throw new Error("Said What They Meant ratings must not enter composite score inputs");
    }
  }
  for (const rating of input.ratings ?? []) {
    for (const banned of SAID_WHAT_THEY_MEANT_COMPOSITE_BLOCKLIST) {
      if (banned in (rating as unknown as Record<string, unknown>)) {
        throw new Error(`Said What They Meant rating must not carry ${banned}`);
      }
    }
  }
}
