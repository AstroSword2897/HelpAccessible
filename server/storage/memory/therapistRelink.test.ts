/**
 * F-24 D2 (memory storage, kept in parity with Postgres): one link per therapist and child. A second accept
 * re-activates it, and the lookup prefers an active link over an older revoked duplicate.
 */
import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../MemoryStorage";

async function setup() {
  const store = new MemoryStorage();
  const caregiver = await store.createUser({ email: "cg@example.com", passwordHash: "h", name: "Caregiver", role: "caregiver" });
  const child = await store.createChildProfile({
    userId: caregiver.id, name: "Kid", avatar: "child.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid",
  });
  const therapist = await store.createUser({
    email: "th@example.com", passwordHash: "h", name: "Therapist", role: "therapist",
  } as Parameters<MemoryStorage["createUser"]>[0]);
  const invite = (n: number) =>
    store.createTherapistInvite({
      tokenHash: `hash-${n}`, caregiverId: caregiver.id, childId: child.id, inviteeEmail: therapist.email,
      expiresAt: new Date(Date.now() + 86_400_000),
    });
  return { store, caregiver, child, therapist, invite };
}

describe("therapist re-link after a revoke (memory storage)", () => {
  it("a second accept re-activates the one link and points it at the new invite", async () => {
    const { store, caregiver, child, therapist, invite } = await setup();
    const first = await invite(1);
    const link = await store.acceptTherapistInvite({
      inviteId: first.id, therapistId: therapist.id, childId: child.id, caregiverId: caregiver.id, linkExpiresAt: null,
    });
    await store.revokeTherapistLink(link!.id, caregiver.id);

    const second = await invite(2);
    const relinked = await store.acceptTherapistInvite({
      inviteId: second.id, therapistId: therapist.id, childId: child.id, caregiverId: caregiver.id, linkExpiresAt: null,
    });

    expect(relinked?.id).toBe(link!.id);
    const pair = (await store.listTherapistChildLinksForTherapist(therapist.id)).filter((l) => l.childId === child.id);
    expect(pair.map((l) => ({ status: l.status, inviteId: l.inviteId, revokedAt: l.revokedAt, revokedBy: l.revokedBy }))).toEqual([
      { status: "active", inviteId: second.id, revokedAt: null, revokedBy: null },
    ]);
    expect((await store.getTherapistChildLink(therapist.id, child.id))?.status).toBe("active");
  });

  it("with a legacy duplicate, the lookup returns the active link, not the older revoked one", async () => {
    const { store, caregiver, child, therapist } = await setup();
    const older = { id: 1, therapistId: therapist.id, childId: child.id, caregiverId: caregiver.id, inviteId: 1, status: "revoked",
      grantedAt: new Date(0), revokedAt: new Date(1), revokedBy: caregiver.id, expiresAt: null };
    const newer = { ...older, id: 2, inviteId: 2, status: "active", grantedAt: new Date(2), revokedAt: null, revokedBy: null };
    store.therapistChildLinksList.push(older as never, newer as never);

    expect((await store.getTherapistChildLink(therapist.id, child.id))?.id).toBe(2);
  });
});
