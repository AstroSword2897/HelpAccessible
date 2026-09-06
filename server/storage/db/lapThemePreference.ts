import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { lapThemePrefAudit, lapThemePreference } from "@shared/schema";

export type LapThemeOverrideValue = "auto" | "train_station" | "dino_dig";

export type LapThemePreferenceView = {
  override: LapThemeOverrideValue;
  version: number;
};

function requireDatabase() {
  if (!db) throw new Error("Database is not configured");
  return db;
}

export async function getLapThemePreference(
  childId: number,
): Promise<LapThemePreferenceView | null> {
  const database = requireDatabase();
  const [row] = await database
    .select({
      override: lapThemePreference.override,
      version: lapThemePreference.version,
    })
    .from(lapThemePreference)
    .where(eq(lapThemePreference.childId, childId))
    .limit(1);
  if (!row) return null;
  return { override: row.override, version: row.version };
}

export async function putLapThemePreference(input: {
  childId: number;
  override: LapThemeOverrideValue;
  expectedVersion: number;
  actorUserId: number | null;
  actorRole: "caregiver";
}): Promise<
  | { ok: true; version: number; changed: boolean }
  | { ok: false; error: "version_conflict"; version: number }
> {
  const database = requireDatabase();
  const existing = await getLapThemePreference(input.childId);

  if (existing == null) {
    if (input.expectedVersion !== 0) {
      return { ok: false, error: "version_conflict", version: 0 };
    }
    await database.insert(lapThemePreference).values({
      childId: input.childId,
      override: input.override,
      version: 1,
      updatedByUserId: input.actorUserId,
    });
    await database.insert(lapThemePrefAudit).values({
      childId: input.childId,
      actorUserId: input.actorUserId,
      actorRole: input.actorRole,
      previousOverride: null,
      newOverride: input.override,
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
  const updated = await database
    .update(lapThemePreference)
    .set({
      override: input.override,
      version: nextVersion,
      updatedAt: sql`NOW()`,
      updatedByUserId: input.actorUserId,
    })
    .where(
      and(
        eq(lapThemePreference.childId, input.childId),
        eq(lapThemePreference.version, input.expectedVersion),
      ),
    )
    .returning({ version: lapThemePreference.version });

  if (updated.length === 0) {
    const again = await getLapThemePreference(input.childId);
    return {
      ok: false,
      error: "version_conflict",
      version: again?.version ?? existing.version,
    };
  }

  await database.insert(lapThemePrefAudit).values({
    childId: input.childId,
    actorUserId: input.actorUserId,
    actorRole: input.actorRole,
    previousOverride: existing.override,
    newOverride: input.override,
  });

  return { ok: true, version: nextVersion, changed: true };
}

export async function countLapThemePrefAudit(childId: number): Promise<number> {
  const database = requireDatabase();
  const [row] = await database
    .select({ n: sql<number>`count(*)::int` })
    .from(lapThemePrefAudit)
    .where(eq(lapThemePrefAudit.childId, childId));
  return Number(row?.n ?? 0);
}
