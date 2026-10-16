import { eq } from "drizzle-orm";
import { db } from "../../db";
import { playtimeSettings } from "@shared/schema";
import type { PlaytimeSettingsRow } from "@shared/schema";
import type { PlaytimeSettings } from "@shared/learn-and-play/playtimeSettings";

function requireDatabase() {
  if (!db) throw new Error("Database is not configured");
  return db;
}

export async function getPlaytimeSettings(childId: number): Promise<PlaytimeSettingsRow | null> {
  const database = requireDatabase();
  const [row] = await database
    .select()
    .from(playtimeSettings)
    .where(eq(playtimeSettings.childId, childId));
  return row ?? null;
}

export async function upsertPlaytimeSettings(
  childId: number,
  settings: PlaytimeSettings,
): Promise<PlaytimeSettingsRow> {
  const database = requireDatabase();
  const now = new Date();
  const values = {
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
  const [row] = await database
    .insert(playtimeSettings)
    .values(values)
    .onConflictDoUpdate({
      target: playtimeSettings.childId,
      set: {
        allowedWorldIds: values.allowedWorldIds,
        allowedDomainIds: values.allowedDomainIds,
        sessionDurationMinutes: values.sessionDurationMinutes,
        sensoryIntensity: values.sensoryIntensity,
        reducedMotion: values.reducedMotion,
        soundEnabled: values.soundEnabled,
        allowedCommunicationModalities: values.allowedCommunicationModalities,
        requiredSubdomainIds: values.requiredSubdomainIds,
        customizationEnabled: values.customizationEnabled,
        allowedCustomizationIds: values.allowedCustomizationIds,
        updatedAt: now,
      },
    })
    .returning();
  return row;
}
