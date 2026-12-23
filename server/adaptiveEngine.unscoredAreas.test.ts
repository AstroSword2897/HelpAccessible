/**
 * Skill check v2 (docs/assessment/SKILL_CHECK_V2.md, "Consumers"): an area the caregiver could not answer is saved
 * as null. The adaptive baseline must treat it as unknown (the same as absent), not fail and not read it as "most
 * support".
 */
import { describe, expect, it } from "vitest";
import { MemoryStorage } from "./storage";
import { getAdaptiveReadModel } from "./adaptiveEngine";

async function childWithAssessment(domainScores: Record<string, number | null>) {
  const storage = new MemoryStorage();
  const user = await storage.createUser({ email: "unscored@example.com", passwordHash: "hash", name: "Caregiver" });
  const child = await storage.createChildProfile({
    userId: user.id,
    name: "Ari",
    avatar: "ari.png",
    theme: "calm",
    complexityLevel: 2,
    interfaceType: "hybrid",
  });
  await storage.createSkillAssessment({
    childId: child.id,
    domainScores: domainScores as never,
    supportLevel: 2,
    recommendedComplexity: 2,
  });
  return { storage, childId: child.id };
}

describe("adaptive baseline with unscored areas", () => {
  it("builds the same read model for null areas as for absent areas", async () => {
    const withNulls = await childWithAssessment({ communication: 3, social: null, adaptive: null, play: null });
    const absent = await childWithAssessment({ communication: 3 });
    const a = await getAdaptiveReadModel(withNulls.storage, withNulls.childId);
    const b = await getAdaptiveReadModel(absent.storage, absent.childId);
    expect(a.snapshot.state).toEqual(b.snapshot.state);
  });

  it("does not read a null area as the lowest score", async () => {
    const withNull = await childWithAssessment({ communication: null, social: 2, adaptive: 2, play: 2 });
    const lowest = await childWithAssessment({ communication: 1, social: 2, adaptive: 2, play: 2 });
    const a = await getAdaptiveReadModel(withNull.storage, withNull.childId);
    const b = await getAdaptiveReadModel(lowest.storage, lowest.childId);
    expect(a.snapshot.state.communicationAccess).not.toBe(b.snapshot.state.communicationAccess);
  });
});
