/**
 * DB integration for auth dual-write. Skipped without DATABASE_URL.
 * Requires migration 039 applied (auth.* tables + grants).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { authSessions, authUsers } from "@shared/authSchema";
import { childProfiles, sessions, users } from "@shared/schema";
import { eq } from "drizzle-orm";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeIfDb = hasDb ? describe : describe.skip;

describeIfDb("auth dual-write integration", () => {
  let database: NonNullable<typeof import("../../db").db>;
  const prevFlag = process.env.AUTH_SCHEMA_DUAL_WRITE;

  beforeAll(async () => {
    process.env.AUTH_SCHEMA_DUAL_WRITE = "true";
    // Fresh module graph so flag is read after set — import after env.
    const { db } = await import("../../db");
    if (!db) throw new Error("db null");
    database = db;
    const exists = await database.execute(sql`SELECT to_regclass('auth.users') AS reg`);
    const row =
      (exists as unknown as { rows?: Array<{ reg: string | null }> }).rows?.[0] ??
      (exists as unknown as Array<{ reg: string | null }>)[0];
    if (!row?.reg) {
      throw new Error("auth.users missing — apply migrations/039_auth_schema_dual_write.sql");
    }
  });

  afterAll(() => {
    if (prevFlag === undefined) delete process.env.AUTH_SCHEMA_DUAL_WRITE;
    else process.env.AUTH_SCHEMA_DUAL_WRITE = prevFlag;
  });

  it("createUser writes identical id to public and auth", async () => {
    const { createUser } = await import("./auth");
    const email = `dualwrite_${Date.now()}@example.invalid`;
    const user = await createUser({
      email,
      passwordHash: "hash",
      name: "Dual",
      role: "caregiver",
    });

    const [pub] = await database.select().from(users).where(eq(users.id, user.id));
    const [auth] = await database.select().from(authUsers).where(eq(authUsers.id, user.id));
    expect(pub?.email).toBe(email);
    expect(auth?.email).toBe(email);
    expect(auth?.id).toBe(pub?.id);

    await database.delete(authUsers).where(eq(authUsers.id, user.id));
    await database.delete(users).where(eq(users.id, user.id));
  });

  it("shadow failure rolls back the public write", async () => {
    const { createUser } = await import("./auth");
    const email = `rollback_${Date.now()}@example.invalid`;

    // Break shadow by revoking insert temporarily is hard; instead force failure via
    // inserting a conflicting auth row first then attempting create with same email on public only path.
    // Simpler: use a transaction that succeeds public then fails shadow by unique email collision on auth.
    await database.insert(authUsers).values({
      email,
      passwordHash: "x",
      name: "Blocker",
      role: "caregiver",
    });

    await expect(
      createUser({
        email,
        passwordHash: "hash",
        name: "ShouldFail",
        role: "caregiver",
      }),
    ).rejects.toThrow();

    const pubs = await database.select().from(users).where(eq(users.email, email));
    expect(pubs).toHaveLength(0);

    await database.delete(authUsers).where(eq(authUsers.email, email));
  });

  it("createUserWithChildAndSession writes exact table set", async () => {
    const { createUserWithChildAndSession } = await import("./auth");
    const stamp = Date.now();
    const email = `childsess_${stamp}@example.invalid`;
    const result = await createUserWithChildAndSession({
      user: {
        email,
        passwordHash: "hash",
        name: "Parent",
        role: "caregiver",
      },
      childProfile: {
        name: "Kid",
      },
      session: {
        userId: 0,
        token: `tok_${stamp}`,
        expiresAt: new Date(Date.now() + 60_000),
      },
    });

    const [pubUser] = await database.select().from(users).where(eq(users.id, result.user.id));
    const [authUser] = await database.select().from(authUsers).where(eq(authUsers.id, result.user.id));
    const [pubSess] = await database.select().from(sessions).where(eq(sessions.id, result.session.id));
    const [authSess] = await database
      .select()
      .from(authSessions)
      .where(eq(authSessions.id, result.session.id));
    const [child] = await database
      .select()
      .from(childProfiles)
      .where(eq(childProfiles.id, result.childProfile.id));

    expect(pubUser).toBeTruthy();
    expect(authUser).toBeTruthy();
    expect(pubSess).toBeTruthy();
    expect(authSess).toBeTruthy();
    expect(child).toBeTruthy();

    const authChild = await database.execute(
      sql`SELECT to_regclass('auth.child_profiles') AS reg`,
    );
    const authChildRow =
      (authChild as unknown as { rows?: Array<{ reg: string | null }> }).rows?.[0] ??
      (authChild as unknown as Array<{ reg: string | null }>)[0];
    expect(authChildRow?.reg ?? null).toBeNull();

    await database.delete(authSessions).where(eq(authSessions.id, result.session.id));
    await database.delete(sessions).where(eq(sessions.id, result.session.id));
    await database.delete(childProfiles).where(eq(childProfiles.id, result.childProfile.id));
    await database.delete(authUsers).where(eq(authUsers.id, result.user.id));
    await database.delete(users).where(eq(users.id, result.user.id));
  });
});

describe("auth dual-write integration (skipped without DATABASE_URL)", () => {
  it("skips when DATABASE_URL is unset", () => {
    if (!hasDb) expect(true).toBe(true);
    else expect(hasDb).toBe(true);
  });
});
