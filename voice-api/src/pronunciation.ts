/**
 * Voice-owned pronunciation overrides. Reads/writes voice.pronunciation_overrides
 * only — seeding happens once via the monolith's ADR 003 dual-write path, so
 * this service expects that backfill to have already run (see docs/VOICE.md).
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { voicePronunciationOverrides } from "@shared/voiceSchema";
import type { PronunciationCategory, PronunciationSource } from "@shared/pronunciation/types";
import { voiceDb, VoiceDatabaseUnavailableError } from "./db";

export type { PronunciationCategory, PronunciationSource };

/** Stricter than shared/pronunciation/types's PronunciationOverride: a stored row always has an id and a resolved childId. */
export type PronunciationOverride = {
  id: number;
  childId: number | null;
  term: string;
  spoken: string;
  category: PronunciationCategory;
  verified: boolean;
  source: PronunciationSource;
};

function requireDb() {
  if (!voiceDb) throw new VoiceDatabaseUnavailableError();
  return voiceDb;
}

export async function listPronunciationOverrides(
  childId?: number | null,
): Promise<PronunciationOverride[]> {
  const db = requireDb();
  const global = await db
    .select()
    .from(voicePronunciationOverrides)
    .where(isNull(voicePronunciationOverrides.childId));
  if (childId == null) return global as PronunciationOverride[];
  const child = await db
    .select()
    .from(voicePronunciationOverrides)
    .where(eq(voicePronunciationOverrides.childId, childId));
  return [...global, ...child] as PronunciationOverride[];
}

export async function upsertPronunciationOverride(input: {
  childId: number | null;
  term: string;
  spoken: string;
  category?: PronunciationCategory;
  verified?: boolean;
  source?: PronunciationSource;
}): Promise<PronunciationOverride> {
  const db = requireDb();
  const term = input.term.trim().toLowerCase().slice(0, 80);
  const spoken = input.spoken.trim().slice(0, 200);
  if (!term || !spoken) throw Object.assign(new Error("term and spoken are required"), { status: 400 });

  const category = input.category ?? "general";
  const verified = input.verified ?? input.source === "caregiver";
  const source = input.source ?? "caregiver";

  const existing =
    input.childId == null
      ? await db
          .select()
          .from(voicePronunciationOverrides)
          .where(
            and(
              isNull(voicePronunciationOverrides.childId),
              sql`lower(${voicePronunciationOverrides.term}) = ${term}`,
            ),
          )
          .limit(1)
      : await db
          .select()
          .from(voicePronunciationOverrides)
          .where(
            and(
              eq(voicePronunciationOverrides.childId, input.childId),
              sql`lower(${voicePronunciationOverrides.term}) = ${term}`,
            ),
          )
          .limit(1);

  if (existing[0]) {
    const [updated] = await db
      .update(voicePronunciationOverrides)
      .set({ spoken, category, verified, source, updatedAt: new Date() })
      .where(eq(voicePronunciationOverrides.id, existing[0].id))
      .returning();
    return updated as PronunciationOverride;
  }

  const [inserted] = await db
    .insert(voicePronunciationOverrides)
    .values({ childId: input.childId, term, spoken, category, verified, source })
    .returning();
  return inserted as PronunciationOverride;
}

export async function deletePronunciationOverride(id: number, childId: number): Promise<boolean> {
  const db = requireDb();
  const deleted = await db
    .delete(voicePronunciationOverrides)
    .where(
      and(
        eq(voicePronunciationOverrides.id, id),
        eq(voicePronunciationOverrides.childId, childId),
      ),
    )
    .returning({ id: voicePronunciationOverrides.id });
  return deleted.length > 0;
}
