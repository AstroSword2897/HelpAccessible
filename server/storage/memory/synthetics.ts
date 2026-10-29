import { DEFAULT_CHILD_THEME, type SyntheticAccountRow } from "@shared/schema";
import { DISPOSABLE_PUBLIC_ID_MAX, DISPOSABLE_PUBLIC_ID_MIN, SYNTHETIC_POOL, disposablePublicId } from "@shared/synthetics/pool";
import { isSyntheticSignupEmail, syntheticEmail } from "@shared/synthetics/email";
import type { StoredSyntheticPersona, SyntheticPoolPersona } from "@shared/synthetics/scenario";
import type { MemoryStorage } from "../MemoryStorage";
import { hashPassword } from "../../auth";
import { syntheticCaregiverPin } from "../../synthetics/caregiverPin";

export async function provisionSyntheticPool(store: MemoryStorage, password: string): Promise<{ upserted: number }> {
  const passwordHash = await hashPassword(password);
  const pinHash = await hashPassword(syntheticCaregiverPin());
  let upserted = 0;
  for (const slot of SYNTHETIC_POOL) {
    const email = syntheticEmail(slot.publicId);
    let user = [...store.users.values()].find((u) => u.email === email);
    if (!user) {
      user = await store.createUser({
        email,
        passwordHash,
        name: `Synthetic ${slot.publicId}`,
        role: slot.persona === "therapist" ? "therapist" : "caregiver",
      });
    }
    // 1.3a: the therapist persona has no family of its own; its link is made by ensureSyntheticTherapistLink.
    if (slot.persona === "therapist") {
      addPoolRowIfMissing(store, slot.publicId, user.id, slot.persona, "idle");
      upserted += 1;
      continue;
    }
    await store.setParentalPin(user.id, pinHash);
    await store.setParentalPinLockEnabled(user.id, true);
    const kids = await store.getChildProfilesByUserId(user.id);
    // D-1: households provisioned before the setup record existed are set up too.
    if (slot.persona !== "new_caregiver") {
      for (const k of kids) if (k.setupAcknowledgedAt == null) await store.updateChildProfile(k.id, { setupAcknowledgedAt: new Date() });
    }
    if (slot.persona !== "new_caregiver" && kids.length === 0) {
      const child = await store.createChildProfile({
        userId: user.id,
        name: `Child ${slot.publicId}`,
        avatar: "default-avatar.png",
        theme: DEFAULT_CHILD_THEME,
        complexityLevel: 1,
        interfaceType: "hybrid",
        sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
      });
      // D-1: a provisioned household is already set up (the onboarding journey uses new_caregiver, which has no child).
      await store.updateChildProfile(child.id, { setupAcknowledgedAt: new Date() });
      if (slot.persona === "power_user") {
        await store.createSessionLog({
          childId: child.id,
          eventType: "communication",
          details: "Yes",
        });
      }
    }
    addPoolRowIfMissing(store, slot.publicId, user.id, slot.persona, "idle");
    upserted += 1;
  }
  return { upserted };
}

function addPoolRowIfMissing(
  store: MemoryStorage,
  publicId: string,
  userId: number,
  persona: StoredSyntheticPersona,
  status: "idle" | "leased",
): void {
  if ([...store.syntheticAccounts.values()].some((row) => row.publicId === publicId)) return;
  const id = store.nextSyntheticAccountId++;
  const leased = status === "leased";
  store.syntheticAccounts.set(id, {
    id,
    publicId,
    userId,
    persona,
    environment: "staging",
    status,
    leaseUntil: leased ? new Date(Date.now() + 15 * 60 * 1000) : null,
    lastRunAt: leased ? new Date() : null,
    createdAt: new Date(),
  });
}

/** 1.3d: as the Postgres version (server/storage/db/synthetics.ts). */
export async function provisionDisposableSyntheticAccount(
  store: MemoryStorage,
  password: string,
): Promise<{ publicId: string; email: string; userId: number }> {
  const taken = new Set([...store.syntheticAccounts.values()].map((row) => row.publicId));
  for (let n = DISPOSABLE_PUBLIC_ID_MIN; n <= DISPOSABLE_PUBLIC_ID_MAX; n++) {
    const publicId = disposablePublicId(n);
    const email = syntheticEmail(publicId);
    if (taken.has(publicId) || [...store.users.values()].some((u) => u.email === email)) continue;
    const user = await store.createUser({ email, passwordHash: await hashPassword(password), name: `Synthetic ${publicId}`, role: "caregiver" });
    await store.setParentalPin(user.id, await hashPassword(syntheticCaregiverPin()));
    await store.setParentalPinLockEnabled(user.id, true);
    const disposableChild = await store.createChildProfile({
      userId: user.id,
      name: `Child ${publicId}`,
      avatar: "default-avatar.png",
      theme: DEFAULT_CHILD_THEME,
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });
    await store.updateChildProfile(disposableChild.id, { setupAcknowledgedAt: new Date() }); // D-1
    addPoolRowIfMissing(store, publicId, user.id, "disposable", "leased");
    return { publicId, email, userId: user.id };
  }
  throw new Error("no free disposable synthetic id (SU-900 to SU-999): run the sweep");
}

/** 1.3d: as the Postgres version. */
export async function listSyntheticSweepCandidates(store: MemoryStorage, signupMinAgeMs: number): Promise<number[]> {
  const now = new Date();
  const signupOlderThan = new Date(now.getTime() - signupMinAgeMs);
  const ids = [...store.syntheticAccounts.values()]
    .filter((row) => row.persona === "disposable" && (row.status !== "leased" || (row.leaseUntil != null && row.leaseUntil < now)))
    .map((row) => row.userId);
  for (const user of store.users.values()) {
    if (isSyntheticSignupEmail(user.email) && user.createdAt != null && user.createdAt < signupOlderThan) ids.push(user.id);
  }
  return [...new Set(ids)];
}

export async function leaseSyntheticAccount(
  store: MemoryStorage,
  persona: SyntheticPoolPersona,
): Promise<SyntheticAccountRow | undefined> {
  const now = new Date();
  const candidate = [...store.syntheticAccounts.values()].find(
    (row) =>
      row.persona === persona &&
      (row.status === "idle" || (row.status === "leased" && row.leaseUntil != null && row.leaseUntil < now)),
  );
  if (!candidate) return undefined;
  candidate.status = "leased";
  candidate.leaseUntil = new Date(Date.now() + 15 * 60 * 1000);
  candidate.lastRunAt = now;
  return candidate;
}

export async function releaseSyntheticAccount(store: MemoryStorage, publicId: string): Promise<void> {
  const row = [...store.syntheticAccounts.values()].find((item) => item.publicId === publicId);
  if (!row) return;
  row.status = "idle";
  row.leaseUntil = null;
}

export async function getSyntheticAccountByUserId(
  store: MemoryStorage,
  userId: number,
): Promise<SyntheticAccountRow | undefined> {
  return [...store.syntheticAccounts.values()].find((row) => row.userId === userId);
}

export async function getSyntheticAccountByPublicId(
  store: MemoryStorage,
  publicId: string,
): Promise<SyntheticAccountRow | undefined> {
  return [...store.syntheticAccounts.values()].find((row) => row.publicId === publicId);
}

export async function countLeasedSyntheticAccounts(store: MemoryStorage): Promise<number> {
  return [...store.syntheticAccounts.values()].filter((row) => row.status === "leased").length;
}

export async function resetSyntheticNewCaregiverAccounts(store: MemoryStorage): Promise<{ resetUsers: number }> {
  const rows = [...store.syntheticAccounts.values()].filter((row) => row.persona === "new_caregiver");
  for (const row of rows) {
    const childIds = new Set(
      [...store.childProfiles.values()]
        .filter((child) => child.userId === row.userId)
        .map((child) => child.id),
    );
    store.sessionLogs = store.sessionLogs.filter((log) => !childIds.has(log.childId));
    for (const childId of childIds) {
      store.childProfiles.delete(childId);
    }
    row.status = "idle";
    row.leaseUntil = null;
  }
  return { resetUsers: rows.length };
}
