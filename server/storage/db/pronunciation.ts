/** Pronunciation overrides in Postgres: global seeds (child_id NULL) and per-child caregiver corrections. */
import { and, eq, isNull, sql } from "drizzle-orm";
import { pronunciationOverrides, type PronunciationOverrideRow } from "@shared/schema";
import type {
  PronunciationCategory,
  PronunciationOverride,
  PronunciationOverrideWrite,
  PronunciationSeed,
  PronunciationSource,
} from "@shared/pronunciation/types";
import { requireDatabase } from "../helpers";

function rowToOverride(row: PronunciationOverrideRow): PronunciationOverride {
  return {
    id: row.id,
    childId: row.childId,
    term: row.term,
    spoken: row.spoken,
    category: row.category as PronunciationCategory,
    verified: row.verified,
    source: row.source as PronunciationSource,
  };
}

/** Seeds are checked once per process, as before; the table keeps them across restarts. */
let seedsChecked = false;

export async function ensurePronunciationSeeds(seeds: readonly PronunciationSeed[]): Promise<void> {
  if (seedsChecked) return;
  seedsChecked = true;
  const database = requireDatabase();
  const existing = await database
    .select({ id: pronunciationOverrides.id })
    .from(pronunciationOverrides)
    .where(and(isNull(pronunciationOverrides.childId), eq(pronunciationOverrides.source, "seed")))
    .limit(1);
  if (existing.length > 0) return;
  for (const item of seeds) {
    await database.insert(pronunciationOverrides).values({
      childId: null,
      term: item.term.toLowerCase(),
      spoken: item.spoken,
      category: item.category,
      verified: true,
      source: "seed",
      updatedAt: new Date(),
    });
  }
}

export async function listPronunciationOverrides(childId: number | null): Promise<PronunciationOverride[]> {
  const database = requireDatabase();
  const global = await database.select().from(pronunciationOverrides).where(isNull(pronunciationOverrides.childId));
  if (childId == null) return global.map(rowToOverride);
  const child = await database.select().from(pronunciationOverrides).where(eq(pronunciationOverrides.childId, childId));
  return [...global, ...child].map(rowToOverride);
}

export async function upsertPronunciationOverride(write: PronunciationOverrideWrite): Promise<PronunciationOverride> {
  const database = requireDatabase();
  // Manual upsert: the unique indexes are partial, so onConflictDoUpdate is awkward.
  const sameChild =
    write.childId == null ? isNull(pronunciationOverrides.childId) : eq(pronunciationOverrides.childId, write.childId);
  const existing = await database
    .select()
    .from(pronunciationOverrides)
    .where(and(sameChild, sql`lower(${pronunciationOverrides.term}) = ${write.term}`))
    .limit(1);

  if (existing[0]) {
    const [updated] = await database
      .update(pronunciationOverrides)
      .set({
        spoken: write.spoken,
        category: write.category,
        verified: write.verified,
        source: write.source,
        updatedAt: new Date(),
      })
      .where(eq(pronunciationOverrides.id, existing[0].id))
      .returning();
    return rowToOverride(updated!);
  }

  const [inserted] = await database
    .insert(pronunciationOverrides)
    .values({ ...write, updatedAt: new Date() })
    .returning();
  return rowToOverride(inserted!);
}

export async function deletePronunciationOverride(id: number, childId: number): Promise<boolean> {
  const deleted = await requireDatabase()
    .delete(pronunciationOverrides)
    .where(and(eq(pronunciationOverrides.id, id), eq(pronunciationOverrides.childId, childId)))
    .returning({ id: pronunciationOverrides.id });
  return deleted.length > 0;
}
