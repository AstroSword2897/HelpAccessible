import type { SyntheticAccountRow } from "@shared/schema";
import { SYNTHETIC_POOL } from "@shared/synthetics/pool";
import { syntheticEmail } from "@shared/synthetics/email";
import type { SyntheticPersona } from "@shared/synthetics/scenario";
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
        role: "caregiver",
      });
    }
    await store.setParentalPin(user.id, pinHash);
    await store.setParentalPinLockEnabled(user.id, true);
    const kids = await store.getChildProfilesByUserId(user.id);
    if (slot.persona !== "new_caregiver" && kids.length === 0) {
      const child = await store.createChildProfile({
        userId: user.id,
        name: `Child ${slot.publicId}`,
        avatar: "default-avatar.png",
        theme: "calm",
        complexityLevel: 1,
        interfaceType: "hybrid",
        sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
      });
      if (slot.persona === "power_user") {
        await store.createSessionLog({
          childId: child.id,
          eventType: "communication",
          details: "Yes",
        });
      }
    }
    if (![...store.syntheticAccounts.values()].some((row) => row.publicId === slot.publicId)) {
      const id = store.nextSyntheticAccountId++;
      store.syntheticAccounts.set(id, {
        id,
        publicId: slot.publicId,
        userId: user.id,
        persona: slot.persona,
        environment: "staging",
        status: "idle",
        leaseUntil: null,
        lastRunAt: null,
        createdAt: new Date(),
      });
    }
    upserted += 1;
  }
  return { upserted };
}

export async function leaseSyntheticAccount(
  store: MemoryStorage,
  persona: SyntheticPersona,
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
