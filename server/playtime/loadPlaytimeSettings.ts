import { normalizePlaytimeSettings, type PlaytimeSettings } from "@shared/learn-and-play/playtimeSettings";
import { recordPlaytimeEmptyAllowedList } from "../observability/metrics";
import { storage } from "../storage";

/**
 * The one way server code reads a child's Playtime settings: normalised to the allowed-list
 * contract (null = all, [] = nothing). A stored non-empty list that normalises to [] (every id
 * unknown, or not a list) fails closed and is counted; an intentional [] is not.
 */
export async function loadPlaytimeSettings(childId: number): Promise<PlaytimeSettings> {
  const raw = (await storage.getPlaytimeSettings(childId)) as Record<string, unknown> | null;
  const settings = normalizePlaytimeSettings(raw);
  if (collapsedToEmpty(raw?.allowedWorldIds, settings.allowedWorldIds)) recordPlaytimeEmptyAllowedList("worlds");
  if (collapsedToEmpty(raw?.allowedDomainIds, settings.allowedDomainIds)) recordPlaytimeEmptyAllowedList("domains");
  return settings;
}

function collapsedToEmpty(stored: unknown, normalized: readonly string[] | null): boolean {
  if (stored === undefined || stored === null || normalized === null || normalized.length > 0) return false;
  return !(Array.isArray(stored) && stored.length === 0);
}
