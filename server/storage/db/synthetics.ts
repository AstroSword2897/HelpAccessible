import { and, eq, inArray, isNull, like, sql } from "drizzle-orm";
import { PG_UNIQUE_VIOLATION, pgErrorCode } from "./pgErrors";
import { z } from "zod";
import { db } from "../../db";
import { DISPOSABLE_PUBLIC_ID_MAX, DISPOSABLE_PUBLIC_ID_MIN, SYNTHETIC_POOL, disposablePublicId } from "@shared/synthetics/pool";
import { isSyntheticSignupEmail, SYNTHETIC_EMAIL_DOMAIN, syntheticEmail } from "@shared/synthetics/email";
import type { SyntheticPoolPersona } from "@shared/synthetics/scenario";
import {
  syntheticAccountStatusSchema,
  childProfiles,
  parentalControls,
  sessionLogs,
  syntheticAccounts,
  users,
  type SyntheticAccountRow,
  DEFAULT_CHILD_THEME,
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
    persona: z.enum(["new_caregiver", "returning", "power_user", "therapist", "disposable"]),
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
        role: slot.persona === "therapist" ? "therapist" : "caregiver",
      }).returning();
      userId = created.id;
    } else {
      await database.update(users).set({ passwordHash }).where(eq(users.id, userId));
    }
    // 1.3a: the therapist persona has no family of its own; its link is made by ensureSyntheticTherapistLink.
    if (slot.persona === "therapist") {
      await insertPoolRowIfMissing(slot.publicId, userId, slot.persona, environment);
      upserted += 1;
      continue;
    }
    await database
      .insert(parentalControls)
      .values({ userId, pinHash, pinLockEnabled: true, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: parentalControls.userId,
        set: { pinHash, pinLockEnabled: true, failedAttempts: 0, lockedUntil: null, updatedAt: new Date() },
      });
    const kids = await database.select().from(childProfiles).where(eq(childProfiles.userId, userId));
    // D-1: households provisioned before the setup record existed are set up too (re-provisioning keeps the pool usable).
    if (slot.persona !== "new_caregiver" && kids.some((k) => k.setupAcknowledgedAt == null)) {
      await database
        .update(childProfiles)
        .set({ setupAcknowledgedAt: new Date() })
        .where(and(eq(childProfiles.userId, userId), isNull(childProfiles.setupAcknowledgedAt)));
    }
    if (slot.persona !== "new_caregiver" && kids.length === 0) {
      const [child] = await database.insert(childProfiles).values({
        userId,
        name: `Child ${slot.publicId}`,
        avatar: "default-avatar.png",
        theme: DEFAULT_CHILD_THEME,
        complexityLevel: 1,
        interfaceType: "hybrid",
        sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
        instructionalSupport: DEFAULT_INSTRUCTIONAL_SUPPORT,
        setupAcknowledgedAt: new Date(), // D-1: a provisioned household is already set up
      }).returning();
      if (slot.persona === "power_user") {
        await database.insert(sessionLogs).values({
          childId: child.id,
          eventType: "communication",
          details: "Yes",
        });
      }
    }
    await insertPoolRowIfMissing(slot.publicId, userId, slot.persona, environment);
    upserted += 1;
  }
  return { upserted };
}

async function insertPoolRowIfMissing(publicId: string, userId: number, persona: SyntheticPoolPersona, environment: string): Promise<void> {
  const database = requireDatabase();
  const [leaseRow] = await database.select().from(syntheticAccounts).where(eq(syntheticAccounts.publicId, publicId)).limit(1);
  if (!leaseRow) {
    await database.insert(syntheticAccounts).values({ publicId, userId, persona, environment, status: "idle" });
  }
}

/**
 * 1.3d: one caregiver with a child and the synthetic PIN, at the first free id in the disposable range, already leased.
 * The delete_account journey deletes it; the sweep deletes any a failed run left behind.
 */
export async function provisionDisposableSyntheticAccount(password: string): Promise<{ publicId: string; email: string; userId: number }> {
  const database = requireDatabase();
  const environment = syntheticsEnvironment();
  const passwordHash = await hashPassword(password);
  const pinHash = await hashPassword(syntheticCaregiverPin());
  const taken = new Set(
    (await database.select({ publicId: syntheticAccounts.publicId }).from(syntheticAccounts).where(like(syntheticAccounts.publicId, "SU-9%"))).map((r) => r.publicId),
  );
  for (let n = DISPOSABLE_PUBLIC_ID_MIN; n <= DISPOSABLE_PUBLIC_ID_MAX; n++) {
    const publicId = disposablePublicId(n);
    if (taken.has(publicId)) continue;
    const email = syntheticEmail(publicId);
    const [existingUser] = await database.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existingUser) continue; // an account left without its pool row: the sweep cannot see it, so never reuse the address
    try {
      return await createDisposable(publicId, email, passwordHash, pinHash, environment);
    } catch (err) {
      // Another runner took this id between the check and the insert: try the next one.
      if (pgErrorCode(err) === PG_UNIQUE_VIOLATION) continue; // drizzle 0.44+: the code is on err.cause
      throw err;
    }
  }
  throw new Error("no free disposable synthetic id (SU-900 to SU-999): run the sweep");
}


async function createDisposable(
  publicId: string,
  email: string,
  passwordHash: string,
  pinHash: string,
  environment: string,
): Promise<{ publicId: string; email: string; userId: number }> {
  const database = requireDatabase();
  return database.transaction(async (tx) => {
    const [user] = await tx.insert(users).values({ email, passwordHash, name: `Synthetic ${publicId}`, role: "caregiver" }).returning();
    await tx.insert(parentalControls).values({ userId: user.id, pinHash, pinLockEnabled: true, updatedAt: new Date() });
    await tx.insert(childProfiles).values({
      userId: user.id,
      name: `Child ${publicId}`,
      avatar: "default-avatar.png",
      theme: DEFAULT_CHILD_THEME,
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
      instructionalSupport: DEFAULT_INSTRUCTIONAL_SUPPORT,
      setupAcknowledgedAt: new Date(), // D-1
    });
    await tx.insert(syntheticAccounts).values({
      publicId,
      userId: user.id,
      persona: "disposable",
      environment,
      status: "leased",
      leaseUntil: new Date(Date.now() + LEASE_MS),
      lastRunAt: new Date(),
    });
    return { publicId, email, userId: user.id };
    });
}

/**
 * 1.3d: accounts the sweep may delete: disposable accounts not leased by a running journey, and per-run signup
 * accounts (exact `signup-<24 hex>` form) at least `signupMinAgeMs` old. Never a pool account.
 * Ages are compared on the database clock: users.created_at is a timestamp without time zone set by now(), so
 * comparing it with a client Date would be off by the server's UTC offset.
 */
export async function listSyntheticSweepCandidates(signupMinAgeMs: number): Promise<number[]> {
  const database = requireDatabase();
  const disposable = await database
    .select({ userId: syntheticAccounts.userId })
    .from(syntheticAccounts)
    .where(
      and(
        eq(syntheticAccounts.persona, "disposable"),
        sql`(${syntheticAccounts.status} <> 'leased' OR ${syntheticAccounts.leaseUntil} < now())`,
      ),
    );
  const ids = disposable.map((r) => r.userId);
  const signups = await database
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(
      and(
        like(users.email, `signup-%@${SYNTHETIC_EMAIL_DOMAIN}`),
        sql`${users.createdAt} < now() - make_interval(secs => ${signupMinAgeMs / 1000})`,
      ),
    );
  ids.push(...signups.filter((u) => isSyntheticSignupEmail(u.email)).map((u) => u.id));
  return [...new Set(ids)];
}

/** Atomic lease: safe for concurrent runners (FOR UPDATE SKIP LOCKED). */
export async function leaseSyntheticAccount(persona: SyntheticPoolPersona): Promise<SyntheticAccountRow | undefined> {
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
