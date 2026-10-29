/** @vitest-environment node */
/**
 * SYN-2 (plan 1.3a, 1.3d) on Postgres via DatabaseStorage: the therapist link is made once however often the pool is
 * provisioned; concurrent disposable provisions get distinct ids (a race on an id moves to the next one); the sweep
 * selects only released disposable accounts and old per-run signup accounts, and the real deletion removes them.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DatabaseStorage, resetStorageForTests, setStorageForTests, storage } from "../../server/storage";
import { ensureSyntheticTherapistLink } from "../../server/synthetics/therapistLink";
import { deleteAccount } from "../../server/accountDeletion/deleteAccount";
import { syntheticEmail, syntheticSignupEmail } from "../../shared/synthetics/email";
import { db } from "../../server/db";
import { users } from "../../shared/schema";
import { eq, sql } from "drizzle-orm";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;
const PASSWORD = "Synthetic-password-1!";

describeSystem("synthetic personas on Postgres (SYN-2)", () => {
  const previousPin = process.env.SYNTHETICS_CAREGIVER_PIN;
  beforeAll(() => {
    process.env.NODE_ENV = "test";
    process.env.SYNTHETICS_CAREGIVER_PIN = "4821";
    setStorageForTests(new DatabaseStorage());
  });
  afterAll(() => {
    if (previousPin === undefined) delete process.env.SYNTHETICS_CAREGIVER_PIN;
    else process.env.SYNTHETICS_CAREGIVER_PIN = previousPin;
    resetStorageForTests();
  });

  it("links the therapist persona once, however often the pool is provisioned", async () => {
    await storage.provisionSyntheticPool(PASSWORD);
    await ensureSyntheticTherapistLink(storage);
    await storage.provisionSyntheticPool(PASSWORD);
    const again = await ensureSyntheticTherapistLink(storage);

    expect(again.created).toBe(false);
    const therapist = await storage.getUserByEmail(syntheticEmail("SU-013"));
    expect(therapist?.role).toBe("therapist");
    const link = await storage.getTherapistChildLink(therapist!.id, again.childId);
    expect(link?.status).toBe("active");
    expect(await storage.getChildProfilesByUserId(therapist!.id)).toEqual([]);
  });

  it("gives concurrent disposable provisions distinct ids", async () => {
    const made = await Promise.all([1, 2, 3].map(() => storage.provisionDisposableSyntheticAccount(PASSWORD)));

    expect(new Set(made.map((m) => m.publicId)).size).toBe(3);
    for (const m of made) {
      expect(m.publicId).toMatch(/^SU-9\d\d$/);
      expect(await storage.getChildProfilesByUserId(m.userId)).toHaveLength(1);
      await storage.releaseSyntheticAccount(m.publicId);
    }
  });

  it("sweeps released disposable and old signup accounts through the real deletion, and nothing else", async () => {
    const held = await storage.provisionDisposableSyntheticAccount(PASSWORD);
    const released = await storage.provisionDisposableSyntheticAccount(PASSWORD);
    await storage.releaseSyntheticAccount(released.publicId);
    const stamp = Date.now().toString(16).padStart(12, "0").slice(-12);
    const oldSignup = await storage.createUser({ email: syntheticSignupEmail(`${stamp}aaaaaaaaaaaa`), passwordHash: "h", name: "s", role: "caregiver" });
    const newSignup = await storage.createUser({ email: syntheticSignupEmail(`${stamp}bbbbbbbbbbbb`), passwordHash: "h", name: "s", role: "caregiver" });
    const real = await storage.createUser({ email: `parent-${stamp}@example.com`, passwordHash: "h", name: "p", role: "caregiver" });
    // Aged on the database clock, as created_at is (a timestamp without time zone set by now()).
    for (const id of [oldSignup.id, real.id]) await db!.update(users).set({ createdAt: sql`now() - interval '2 hours'` }).where(eq(users.id, id));

    const candidates = await storage.listSyntheticSweepCandidates(60 * 60 * 1000);

    expect(candidates).toEqual(expect.arrayContaining([released.userId, oldSignup.id]));
    for (const kept of [held.userId, newSignup.id, real.id]) expect(candidates).not.toContain(kept);
    const pool = await storage.getSyntheticAccountByPublicId("SU-002");
    expect(candidates).not.toContain(pool!.userId);

    for (const id of [released.userId, oldSignup.id]) await deleteAccount(storage, id);
    expect(await storage.getUserById(released.userId)).toBeUndefined();
    expect(await storage.getSyntheticAccountByPublicId(released.publicId)).toBeUndefined();
    expect(await storage.getUserById(oldSignup.id)).toBeUndefined();
    await storage.releaseSyntheticAccount(held.publicId);
  });
});
