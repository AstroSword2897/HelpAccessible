import { eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db";
import { SYNTHETIC_POOL } from "@shared/synthetics/pool";
import { syntheticEmail } from "@shared/synthetics/email";
import { SYNTHETIC_PERSONAS, type SyntheticPersona } from "@shared/synthetics/scenario";
import {
  syntheticAccountStatusSchema,
  childProfiles,
  parentalControls,
  sessionLogs,
  syntheticAccounts,
  users,
  type SyntheticAccountRow,
} from "@shared/schema";
import { syntheticsEnvironment } from "../../synthetics/config";
import { syntheticCaregiverPin } from "../../synthetics/caregiverPin";
import { hashPassword } from "../../auth";
import { DEFAULT_INSTRUCTIONAL_SUPPORT } from "@shared/instructional-safety/instructionalSupport";

const LEASE_MS = 15 * 60 * 1000;

/** Raw `RETURNING *` from `database.execute` may use snake_case or camelCase column names. */
const leasedSyntheticSqlRowSchema = z
  .object({
    id: z.coerce.number().int().positive(),
    public_id: z.string().min(1).optional(),
    publicId: z.string().min(1).optional(),
    user_id: z.coerce.number().int().positive().optional(),
    userId: z.coerce.number().int().positive().optional(),
    persona: z.enum(SYNTHETIC_PERSONAS),
    environment: z.string().min(1),
    status: syntheticAccountStatusSchema,
    lease_until: z.union([z.string(), z.date(), z.null()]).optional(),
    leaseUntil: z.union([z.string(), z.date(), z.null()]).optional(),
    last_run_at: z.union([z.string(), z.date(), z.null()]).optional(),
    lastRunAt: z.union([z.string(), z.date(), z.null()]).optional(),
    created_at: z.union([z.string(), z.date()]).optional(),
    createdAt: z.union([z.string(), z.date()]).optional(),
  })
  .transform((row): SyntheticAccountRow => {
    const publicId = row.publicId ?? row.public_id;
    const userId = row.userId ?? row.user_id;
    const leaseRaw = row.leaseUntil ?? row.lease_until ?? null;
    const lastRunRaw = row.lastRunAt ?? row.last_run_at ?? null;
    const createdRaw = row.createdAt ?? row.created_at;
    if (!publicId || userId == null || createdRaw == null) {
      throw new Error("synthetic_accounts RETURNING row missing required columns");
    }
    return {
      id: row.id,
      publicId,
      userId,
      persona: row.persona,
      environment: row.environment,
      status: row.status,
      leaseUntil: leaseRaw == null ? null : leaseRaw instanceof Date ? leaseRaw : new Date(leaseRaw),
      lastRunAt: lastRunRaw == null ? null : lastRunRaw instanceof Date ? lastRunRaw : new Date(lastRunRaw),
      createdAt: createdRaw instanceof Date ? createdRaw : new Date(createdRaw),
    };
  });

function requireDatabase() {
  if (!db) throw new Error("Database is not configured");
  return db;
}

function mapSyntheticRow(row: unknown): SyntheticAccountRow {
  return leasedSyntheticSqlRowSchema.parse(row);
}

export async function getSyntheticAccountByUserId(userId: number): Promise<SyntheticAccountRow | undefined> {
  const database = requireDatabase();
  const [row] = await database.select().from(syntheticAccounts).where(eq(syntheticAccounts.userId, userId)).limit(1);
  return row;
}

export async function getSyntheticAccountByPublicId(publicId: string): Promise<SyntheticAccountRow | undefined> {
  const database = requireDatabase();
  const [row] = await database.select().from(syntheticAccounts).where(eq(syntheticAccounts.publicId, publicId)).limit(1);
  return row;
}

export async function provisionSyntheticPool(password: string): Promise<{ upserted: number }> {
  const database = requireDatabase();
  const environment = syntheticsEnvironment();
  const passwordHash = await hashPassword(password);
  const pinHash = await hashPassword(syntheticCaregiverPin());
  let upserted = 0;
  for (const slot of SYNTHETIC_POOL) {
    const email = syntheticEmail(slot.publicId);
    const existing = await database.select().from(users).where(eq(users.email, email)).limit(1);
    let userId = existing[0]?.id;
    if (!userId) {
      const [created] = await database.insert(users).values({
        email,
        passwordHash,
        name: `Synthetic ${slot.publicId}`,
        role: "caregiver",
      }).returning();
      userId = created.id;
    } else {
      await database.update(users).set({ passwordHash }).where(eq(users.id, userId));
    }
    await database
      .insert(parentalControls)
      .values({ userId, pinHash, pinLockEnabled: true, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: parentalControls.userId,
        set: { pinHash, pinLockEnabled: true, failedAttempts: 0, lockedUntil: null, updatedAt: new Date() },
      });
    const kids = await database.select().from(childProfiles).where(eq(childProfiles.userId, userId));
    if (slot.persona !== "new_caregiver" && kids.length === 0) {
      const [child] = await database.insert(childProfiles).values({
        userId,
        name: `Child ${slot.publicId}`,
        avatar: "default-avatar.png",
        theme: "calm",
        complexityLevel: 1,
        interfaceType: "hybrid",
        sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
        instructionalSupport: DEFAULT_INSTRUCTIONAL_SUPPORT,
      }).returning();
      if (slot.persona === "power_user") {
        await database.insert(sessionLogs).values({
          childId: child.id,
          eventType: "communication",
          details: "Yes",
        });
      }
    }
    const [leaseRow] = await database.select().from(syntheticAccounts).where(eq(syntheticAccounts.publicId, slot.publicId)).limit(1);
    if (!leaseRow) {
      await database.insert(syntheticAccounts).values({
        publicId: slot.publicId,
        userId,
        persona: slot.persona,
        environment,
        status: "idle",
      });
    }
    upserted += 1;
  }
  return { upserted };
}

/** Atomic lease: safe for concurrent runners (FOR UPDATE SKIP LOCKED). */
export async function leaseSyntheticAccount(persona: SyntheticPersona): Promise<SyntheticAccountRow | undefined> {
  const database = requireDatabase();
  const now = new Date();
  const leaseUntil = new Date(Date.now() + LEASE_MS);
  const raw = await database.execute(sql`
    UPDATE synthetic_accounts
    SET status = 'leased',
        lease_until = ${leaseUntil},
        last_run_at = ${now}
    WHERE id = (
      SELECT id FROM synthetic_accounts
      WHERE persona = ${persona}
        AND (status = 'idle' OR (status = 'leased' AND lease_until < ${now}))
      ORDER BY last_run_at NULLS FIRST, id
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING *
  `);
  const rows = (raw as { rows?: unknown[] }).rows ?? [];
  const row = rows[0];
  return row != null ? mapSyntheticRow(row) : undefined;
}

export async function releaseSyntheticAccount(publicId: string): Promise<void> {
  const database = requireDatabase();
  await database
    .update(syntheticAccounts)
    .set({ status: "idle", leaseUntil: null })
    .where(eq(syntheticAccounts.publicId, publicId));
}

/** Clears onboarding residue so new_caregiver journeys stay idempotent at scale. */
export async function resetSyntheticNewCaregiverAccounts(): Promise<{ resetUsers: number }> {
  const database = requireDatabase();
  const rows = await database
    .select({ userId: syntheticAccounts.userId })
    .from(syntheticAccounts)
    .where(eq(syntheticAccounts.persona, "new_caregiver"));
  const userIds = rows.map((row) => row.userId);
  if (userIds.length === 0) return { resetUsers: 0 };

  const children = await database
    .select({ id: childProfiles.id })
    .from(childProfiles)
    .where(inArray(childProfiles.userId, userIds));
  const childIds = children.map((child) => child.id);
  if (childIds.length > 0) {
    await database.delete(sessionLogs).where(inArray(sessionLogs.childId, childIds));
    await database.delete(childProfiles).where(inArray(childProfiles.id, childIds));
  }

  await database
    .update(syntheticAccounts)
    .set({ status: "idle", leaseUntil: null })
    .where(eq(syntheticAccounts.persona, "new_caregiver"));

  return { resetUsers: userIds.length };
}

export async function countLeasedSyntheticAccounts(): Promise<number> {
  const database = requireDatabase();
  const rows = await database.select({ value: sql<number>`count(*)::int` }).from(syntheticAccounts).where(eq(syntheticAccounts.status, "leased"));
  return rows[0]?.value ?? 0;
}
