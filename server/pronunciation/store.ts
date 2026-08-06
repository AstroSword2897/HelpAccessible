/**
 * Pronunciation exception store (global seed + per-child caregiver corrections).
 * Uses Postgres when available; in-memory map for tests / no-DB mode.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { pronunciationOverrides, type PronunciationOverrideRow } from "@shared/schema";
import { voicePronunciationOverrides } from "@shared/voiceSchema";
import type { PronunciationCategory, PronunciationOverride, PronunciationSource } from "@shared/pronunciation/types";
import { SEED_PRONUNCIATION_EXCEPTIONS } from "@shared/pronunciation/seedExceptions";
import { db } from "../db";
import {
  isVoiceSchemaDualWriteEnabled,
  withVoiceShadow,
} from "../storage/db/voiceDualWrite";
import { getVoiceApiClient, isVoiceApiEnabled } from "../voiceApi";

type MemRow = PronunciationOverride & { id: number };
type VoicePronunciationInsert = typeof voicePronunciationOverrides.$inferInsert;

const MEMORY: MemRow[] = [];
let memSeq = 1;
let seedsLoaded = false;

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

function toVoicePronunciationRow(
  row: PronunciationOverrideRow,
): VoicePronunciationInsert {
  return {
    ...row,
    category: row.category as PronunciationCategory,
    source: row.source as PronunciationSource,
  };
}

async function ensureSeeds(): Promise<void> {
  if (seedsLoaded) return;
  seedsLoaded = true;

  if (db) {
    const existing = await db
      .select({ id: pronunciationOverrides.id })
      .from(pronunciationOverrides)
      .where(and(isNull(pronunciationOverrides.childId), eq(pronunciationOverrides.source, "seed")))
      .limit(1);
    if (existing.length > 0) return;

    for (const item of SEED_PRONUNCIATION_EXCEPTIONS) {
      const now = new Date();
      const values = {
        childId: null,
        term: item.term.toLowerCase(),
        spoken: item.spoken,
        category: item.category,
        verified: true,
        source: "seed",
        createdAt: now,
        updatedAt: now,
      } as const;
      if (!isVoiceSchemaDualWriteEnabled()) {
        await db.insert(pronunciationOverrides).values(values);
        continue;
      }
      await db.transaction(async (tx) => {
        const [row] = await tx.insert(pronunciationOverrides).values(values).returning();
        await withVoiceShadow("pronunciation_overrides", "insert", async () => {
          await tx
            .insert(voicePronunciationOverrides)
            .values(toVoicePronunciationRow(row!));
        });
      });
    }
    return;
  }

  if (MEMORY.some((r) => r.source === "seed" && r.childId == null)) return;
  for (const item of SEED_PRONUNCIATION_EXCEPTIONS) {
    MEMORY.push({
      id: memSeq++,
      childId: null,
      term: item.term.toLowerCase(),
      spoken: item.spoken,
      category: item.category,
      verified: true,
      source: "seed",
    });
  }
}

export async function listPronunciationOverrides(childId?: number | null): Promise<PronunciationOverride[]> {
  if (isVoiceApiEnabled()) {
    return getVoiceApiClient().listPronunciationOverrides(childId);
  }
  await ensureSeeds();
  if (db) {
    const global = await db
      .select()
      .from(pronunciationOverrides)
      .where(isNull(pronunciationOverrides.childId));
    if (childId == null) return global.map(rowToOverride);
    const child = await db
      .select()
      .from(pronunciationOverrides)
      .where(eq(pronunciationOverrides.childId, childId));
    return [...global, ...child].map(rowToOverride);
  }

  const global = MEMORY.filter((r) => r.childId == null);
  if (childId == null) return [...global];
  return [...global, ...MEMORY.filter((r) => r.childId === childId)];
}

export async function upsertPronunciationOverride(input: {
  childId: number | null;
  term: string;
  spoken: string;
  category?: PronunciationCategory;
  verified?: boolean;
  source?: PronunciationSource;
}): Promise<PronunciationOverride> {
  if (isVoiceApiEnabled()) {
    return getVoiceApiClient().upsertPronunciationOverride(input);
  }
  await ensureSeeds();
  const term = input.term.trim().toLowerCase().slice(0, 80);
  const spoken = input.spoken.trim().slice(0, 200);
  if (!term || !spoken) throw Object.assign(new Error("term and spoken are required"), { status: 400 });

  const category = input.category ?? "general";
  const verified = input.verified ?? input.source === "caregiver";
  const source = input.source ?? "caregiver";

  if (db) {
    const database = db;
    // Manual upsert: unique indexes are partial so onConflictDoUpdate is awkward.
    const existing =
      input.childId == null
        ? await db
            .select()
            .from(pronunciationOverrides)
            .where(
              and(
                isNull(pronunciationOverrides.childId),
                sql`lower(${pronunciationOverrides.term}) = ${term}`,
              ),
            )
            .limit(1)
        : await db
            .select()
            .from(pronunciationOverrides)
            .where(
              and(
                eq(pronunciationOverrides.childId, input.childId),
                sql`lower(${pronunciationOverrides.term}) = ${term}`,
              ),
            )
            .limit(1);

    if (existing[0]) {
      const changes = {
        spoken,
        category,
        verified,
        source,
        updatedAt: new Date(),
      };
      if (!isVoiceSchemaDualWriteEnabled()) {
        const [updated] = await database
          .update(pronunciationOverrides)
          .set(changes)
          .where(eq(pronunciationOverrides.id, existing[0].id))
          .returning();
        return rowToOverride(updated!);
      }

      const updated = await database.transaction(async (tx) => {
        const [row] = await tx
          .update(pronunciationOverrides)
          .set(changes)
          .where(eq(pronunciationOverrides.id, existing[0].id))
          .returning();
        await withVoiceShadow("pronunciation_overrides", "update", async () => {
          await tx
            .insert(voicePronunciationOverrides)
            .values(toVoicePronunciationRow(row!))
            .onConflictDoUpdate({
              target: voicePronunciationOverrides.id,
              set: changes,
            });
        });
        return row!;
      });
      return rowToOverride(updated!);
    }

    const now = new Date();
    const values = {
      childId: input.childId,
      term,
      spoken,
      category,
      verified,
      source,
      createdAt: now,
      updatedAt: now,
    };
    if (!isVoiceSchemaDualWriteEnabled()) {
      const [inserted] = await database
        .insert(pronunciationOverrides)
        .values(values)
        .returning();
      return rowToOverride(inserted!);
    }

    const inserted = await database.transaction(async (tx) => {
      const [row] = await tx.insert(pronunciationOverrides).values(values).returning();
      await withVoiceShadow("pronunciation_overrides", "insert", async () => {
        await tx
          .insert(voicePronunciationOverrides)
          .values(toVoicePronunciationRow(row!));
      });
      return row!;
    });
    return rowToOverride(inserted!);
  }

  const idx = MEMORY.findIndex(
    (r) =>
      (input.childId == null ? r.childId == null : r.childId === input.childId) &&
      r.term.toLowerCase() === term,
  );
  if (idx >= 0) {
    MEMORY[idx] = {
      ...MEMORY[idx]!,
      spoken,
      category,
      verified,
      source,
    };
    return MEMORY[idx]!;
  }
  const row: MemRow = {
    id: memSeq++,
    childId: input.childId,
    term,
    spoken,
    category,
    verified,
    source,
  };
  MEMORY.push(row);
  return row;
}

export async function deletePronunciationOverride(id: number, childId: number): Promise<boolean> {
  if (isVoiceApiEnabled()) {
    return getVoiceApiClient().deletePronunciationOverride(id, childId);
  }
  if (db) {
    const where = and(
      eq(pronunciationOverrides.id, id),
      eq(pronunciationOverrides.childId, childId),
    );
    if (!isVoiceSchemaDualWriteEnabled()) {
      const deleted = await db
        .delete(pronunciationOverrides)
        .where(where)
        .returning({ id: pronunciationOverrides.id });
      return deleted.length > 0;
    }

    const deleted = await db.transaction(async (tx) => {
      const rows = await tx
        .delete(pronunciationOverrides)
        .where(where)
        .returning({ id: pronunciationOverrides.id });
      if (rows.length > 0) {
        await withVoiceShadow("pronunciation_overrides", "delete", async () => {
          await tx
            .delete(voicePronunciationOverrides)
            .where(eq(voicePronunciationOverrides.id, id));
        });
      }
      return rows;
    });
    return deleted.length > 0;
  }
  const before = MEMORY.length;
  for (let i = MEMORY.length - 1; i >= 0; i--) {
    if (MEMORY[i]?.id === id && MEMORY[i]?.childId === childId) MEMORY.splice(i, 1);
  }
  return MEMORY.length < before;
}

/** Reset memory store between tests */
export function __resetPronunciationStoreForTests(): void {
  MEMORY.length = 0;
  memSeq = 1;
  seedsLoaded = false;
}
