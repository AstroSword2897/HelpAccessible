import type { LapThemePrefAuditRow, LapThemePreferenceRow } from "@shared/schema";
import type { MemoryStorage } from "../MemoryStorage";
import type {
  LapThemeOverrideValue,
  LapThemePreferenceView,
} from "../db/lapThemePreference";

export async function getLapThemePreference(
  store: MemoryStorage,
  childId: number,
): Promise<LapThemePreferenceView | null> {
  const row = store.lapThemePreferences.find((r) => r.childId === childId);
  if (!row) return null;
  return { override: row.override, version: row.version };
}

export async function putLapThemePreference(
  store: MemoryStorage,
  input: {
    childId: number;
    override: LapThemeOverrideValue;
    expectedVersion: number;
    actorUserId: number | null;
    actorRole: "caregiver";
  },
): Promise<
  | { ok: true; version: number; changed: boolean }
  | { ok: false; error: "version_conflict"; version: number }
> {
  const idx = store.lapThemePreferences.findIndex((r) => r.childId === input.childId);
  const existing = idx >= 0 ? store.lapThemePreferences[idx]! : null;

  if (existing == null) {
    if (input.expectedVersion !== 0) {
      return { ok: false, error: "version_conflict", version: 0 };
    }
    const row: LapThemePreferenceRow = {
      childId: input.childId,
      override: input.override,
      version: 1,
      updatedAt: new Date(),
      updatedByUserId: input.actorUserId,
    };
    store.lapThemePreferences.push(row);
    store.lapThemePrefAudits.push({
      id: store.nextLapThemePrefAuditId++,
      childId: input.childId,
      actorUserId: input.actorUserId,
      actorRole: input.actorRole,
      previousOverride: null,
      newOverride: input.override,
      occurredAt: new Date(),
    });
    return { ok: true, version: 1, changed: true };
  }

  if (existing.version !== input.expectedVersion) {
    return { ok: false, error: "version_conflict", version: existing.version };
  }

  if (existing.override === input.override) {
    return { ok: true, version: existing.version, changed: false };
  }

  const nextVersion = existing.version + 1;
  const updated: LapThemePreferenceRow = {
    ...existing,
    override: input.override,
    version: nextVersion,
    updatedAt: new Date(),
    updatedByUserId: input.actorUserId,
  };
  store.lapThemePreferences[idx] = updated;

  const audit: LapThemePrefAuditRow = {
    id: store.nextLapThemePrefAuditId++,
    childId: input.childId,
    actorUserId: input.actorUserId,
    actorRole: input.actorRole,
    previousOverride: existing.override,
    newOverride: input.override,
    occurredAt: new Date(),
  };
  store.lapThemePrefAudits.push(audit);

  return { ok: true, version: nextVersion, changed: true };
}

export async function countLapThemePrefAudit(
  store: MemoryStorage,
  childId: number,
): Promise<number> {
  return store.lapThemePrefAudits.filter((a) => a.childId === childId).length;
}
