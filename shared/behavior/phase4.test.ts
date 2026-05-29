import { describe, expect, it } from "vitest";
import { MemoryStorage, resetStorageForTests } from "../../server/storage";
import { generateInviteToken, verifyInviteToken } from "../../server/therapistAuth";
import { evaluateCrisisTriggers, persistNewCrisisTriggers } from "../../server/crisisEngine";

describe("therapistAuth", () => {
  it("generateInviteToken produces 48 hex chars", () => {
    const { token, tokenHash } = generateInviteToken();
    expect(token).toHaveLength(48);
    expect(tokenHash).toHaveLength(64);
    expect(verifyInviteToken(token, tokenHash)).toBe(true);
    expect(verifyInviteToken(token + "x", tokenHash)).toBe(false);
  });
});

describe("therapist invite + isolation", () => {
  beforeEach(() => resetStorageForTests());

  it("creates therapist link scoped to one child", async () => {
    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "c@example.com",
      passwordHash: "x",
      name: "Caregiver",
      role: "caregiver",
    } as any);
    const child1 = await storage.createChildProfile({
      userId: caregiver.id,
      name: "A",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
    const child2 = await storage.createChildProfile({
      userId: caregiver.id,
      name: "B",
      avatar: "b.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
    const therapist = await storage.createUser({
      email: "t@example.com",
      passwordHash: "x",
      name: "Therapist",
      role: "therapist",
    } as any);
    const { token, tokenHash } = generateInviteToken();
    const invite = await storage.createTherapistInvite({
      token,
      tokenHash,
      caregiverId: caregiver.id,
      childId: child1.id,
      inviteeEmail: therapist.email,
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    await storage.createTherapistChildLink({
      therapistId: therapist.id,
      childId: child1.id,
      caregiverId: caregiver.id,
      inviteId: invite.id,
    });

    const link1 = await storage.getTherapistChildLink(therapist.id, child1.id);
    const link2 = await storage.getTherapistChildLink(therapist.id, child2.id);
    expect(link1?.status).toBe("active");
    expect(link2).toBeUndefined();
  });
});

describe("evaluateCrisisTriggers", () => {
  beforeEach(() => resetStorageForTests());

  it("does not fire pattern_threshold without persistence snapshots", async () => {
    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "c2@example.com",
      passwordHash: "x",
      name: "C",
      role: "caregiver",
    } as any);
    const child = await storage.createChildProfile({
      userId: caregiver.id,
      name: "Kid",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });

    const result = await evaluateCrisisTriggers({ childId: child.id }, storage);
    expect(result.triggered.some((t) => t.triggerType === "pattern_threshold")).toBe(false);
  });

  it("deduplicates open crisis events", async () => {
    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "c3@example.com",
      passwordHash: "x",
      name: "C",
      role: "caregiver",
    } as any);
    const child = await storage.createChildProfile({
      userId: caregiver.id,
      name: "Kid",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });

    await storage.insertCrisisEvent({
      childId: child.id,
      triggerType: "caregiver_sos",
      severity: "urgent",
      triggerPayload: {},
    });

    const fired = await persistNewCrisisTriggers(
      child.id,
      {
        triggered: [
          {
            triggerType: "caregiver_sos",
            severity: "urgent",
            triggerPayload: {},
          },
        ],
        suppressed: [],
        evaluated: [],
      },
      storage,
    );
    expect(fired).toBe(0);
  });
});
