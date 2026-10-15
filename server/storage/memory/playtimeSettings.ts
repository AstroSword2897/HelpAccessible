import type { PlaytimeSettingsRow } from "@shared/schema";
import type { PlaytimeSettings } from "@shared/learn-and-play/playtimeSettings";
import type { MemoryStorage } from "../MemoryStorage";

export async function getPlaytimeSettings(
  store: MemoryStorage,
  childId: number,
): Promise<PlaytimeSettingsRow | null> {
  return store.playtimeSettings.find((r) => r.childId === childId) ?? null;
}

/** Mirrors the DB layer's contract: caller passes the full desired shape, this persists it. */
export async function upsertPlaytimeSettings(
  store: MemoryStorage,
  childId: number,
  settings: PlaytimeSettings,
): Promise<PlaytimeSettingsRow> {
  const existing = store.playtimeSettings.find((r) => r.childId === childId);
  const now = new Date();
  if (existing) {
    existing.allowedWorldIds = settings.allowedWorldIds;
    existing.allowedDomainIds = settings.allowedDomainIds;
    existing.sessionDurationMinutes = settings.sessionDurationMinutes;
    existing.sensoryIntensity = settings.sensoryIntensity;
    existing.reducedMotion = settings.reducedMotion;
    existing.soundEnabled = settings.soundEnabled;
    existing.allowedCommunicationModalities = settings.allowedCommunicationModalities;
    existing.requiredSubdomainIds = settings.requiredSubdomainIds;
    existing.customizationEnabled = settings.customizationEnabled;
    existing.allowedCustomizationIds = settings.allowedCustomizationIds;
    existing.updatedAt = now;
    return existing;
  }
  const row: PlaytimeSettingsRow = {
    id: store.nextPlaytimeSettingsId++,
    childId,
    allowedWorldIds: settings.allowedWorldIds,
    allowedDomainIds: settings.allowedDomainIds,
    sessionDurationMinutes: settings.sessionDurationMinutes,
    sensoryIntensity: settings.sensoryIntensity,
    reducedMotion: settings.reducedMotion,
    soundEnabled: settings.soundEnabled,
    allowedCommunicationModalities: settings.allowedCommunicationModalities,
    requiredSubdomainIds: settings.requiredSubdomainIds,
    customizationEnabled: settings.customizationEnabled,
    allowedCustomizationIds: settings.allowedCustomizationIds,
    updatedAt: now,
  };
  store.playtimeSettings.push(row);
  return row;
}
