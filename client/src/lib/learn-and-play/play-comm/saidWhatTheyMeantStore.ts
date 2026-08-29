import { storageKeyForChild } from "@shared/learn-and-play/storageKeys";
import {
  SAID_WHAT_THEY_MEANT_STORAGE_SUFFIX,
  SAID_WHAT_THEY_MEANT_VALUES,
  assertSaidWhatTheyMeantIsolated,
  isSaidWhatTheyMeantValue,
  type SaidWhatTheyMeantRating,
  type SaidWhatTheyMeantValue,
} from "@shared/learn-and-play/play-comm";

function readRatings(childId: number): SaidWhatTheyMeantRating[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(storageKeyForChild(childId, SAID_WHAT_THEY_MEANT_STORAGE_SUFFIX));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((row): row is SaidWhatTheyMeantRating => {
      if (!row || typeof row !== "object") return false;
      const rec = row as Record<string, unknown>;
      return (
        typeof rec.id === "string" &&
        rec.childId === childId &&
        isSaidWhatTheyMeantValue(rec.value) &&
        typeof rec.ratedAt === "string"
      );
    });
  } catch {
    return [];
  }
}

function writeRatings(childId: number, ratings: SaidWhatTheyMeantRating[]): void {
  assertSaidWhatTheyMeantIsolated({ ratings });
  localStorage.setItem(
    storageKeyForChild(childId, SAID_WHAT_THEY_MEANT_STORAGE_SUFFIX),
    JSON.stringify(ratings.slice(0, 50)),
  );
}

export function loadSaidWhatTheyMeantRatings(childId: number): SaidWhatTheyMeantRating[] {
  return readRatings(childId);
}

export function appendSaidWhatTheyMeantRating(
  childId: number,
  value: SaidWhatTheyMeantValue,
): SaidWhatTheyMeantRating {
  const rating: SaidWhatTheyMeantRating = {
    id: `swtm:${Date.now()}`,
    childId,
    value,
    ratedAt: new Date().toISOString(),
  };
  const next = [rating, ...readRatings(childId)];
  writeRatings(childId, next);
  return rating;
}

export { SAID_WHAT_THEY_MEANT_VALUES };
