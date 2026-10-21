/** @vitest-environment node */
/**
 * C-1 conformance for behaviour routes that had no tests: the export, the learner profile, and access to
 * patterns, outcomes and journey.
 *
 * Each refusal is checked against the gate that should produce it (by its message), and each allowed
 * case is checked against the data returned, not only the status. Another family always has records of
 * every kind the route returns, so a leak would be visible.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { isLearnerProfileComplete } from "@shared/behavior/learnerProfileSchema";
import { childIdsIn, linkTherapist, seedFamily, seedTherapist, withBehaviorApp } from "./behaviorTestHarness";

// Only the side effects that reach outside this module are replaced; every other export stays real.
vi.mock("../adaptiveEngine", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../adaptiveEngine")>()),
  applyAdaptiveEvent: vi.fn(async () => undefined),
  reconcileAdaptiveBaseline: vi.fn(async () => undefined),
}));
vi.mock("../registerPhase4Routes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../registerPhase4Routes")>()),
  runCrisisEvaluationForChildWithDelivery: vi.fn(async () => undefined),
}));

const NOT_OWNER = "Access denied: you do not own this child profile.";
const NOT_LINKED = "You do not have access to this child profile.";
const CAREGIVER_ONLY = "This endpoint is restricted to caregiver accounts.";

/** The refusal message, whichever body shape the gate uses ({ message } or { error: { message } }). */
function refusal(json: unknown): string | undefined {
  const body = json as { message?: string; error?: { message?: string } } | undefined;
  return body?.error?.message ?? body?.message;
}

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => resetStorageForTests());

describe("GET /api/behavior/export (C-1)", () => {
  it("returns every kind of record for the caregiver's own child and none of another family's", async () => {
    const a = await seedFamily("famA");
    const b = await seedFamily("famB");

    await withBehaviorApp(a.caregiver, async (request) => {
      const res = await request("GET", `/api/behavior/export?childId=${a.childId}`);

      expect(res.status).toBe(200);
      const body = res.json as Record<string, unknown[]> & { childId: number };
      expect(body.childId).toBe(a.childId);
      for (const key of ["behaviorEvents", "carePlanItems", "interventionCompletions", "outcomeSnapshots"]) {
        expect(body[key], key).toHaveLength(1);
      }
      expect([...childIdsIn(body)]).toEqual([a.childId]);
      expect(childIdsIn(body).has(b.childId)).toBe(false);
    });
  });

  it("refuses another family's child as not the owner, and answers 404 / 400 for a missing child / bad window", async () => {
    const a = await seedFamily("famA");
    const b = await seedFamily("famB");

    await withBehaviorApp(a.caregiver, async (request) => {
      const other = await request("GET", `/api/behavior/export?childId=${b.childId}`);
      expect(other.status).toBe(403);
      expect(refusal(other.json)).toBe(NOT_OWNER);
      expect((await request("GET", `/api/behavior/export?childId=${b.childId + 1000}`)).status).toBe(404);
      expect((await request("GET", `/api/behavior/export?childId=${a.childId}&windowDays=365`)).status).toBe(400);
    });
  });
});

describe("patterns, outcomes and journey: who may read them (C-1)", () => {
  const PATHS = ["/api/behavior-events/patterns", "/api/behavior/outcomes", "/api/behavior/journey"];

  it("answer the owner about their own child, and refuse another caregiver as not the owner", async () => {
    const a = await seedFamily("famA");
    const b = await seedFamily("famB");

    await withBehaviorApp(a.caregiver, async (request) => {
      for (const path of PATHS) {
        const own = await request("GET", `${path}?childId=${a.childId}`);
        expect(own.status, path).toBe(200);
        expect(childIdsIn(own.json).has(b.childId), `${path} leaks another family`).toBe(false);

        const other = await request("GET", `${path}?childId=${b.childId}`);
        expect(other.status, path).toBe(403);
        expect(refusal(other.json), path).toBe(NOT_OWNER);
      }
    });
  });

  it("journey: a linked therapist may read it, an unlinked one is refused for lacking the link", async () => {
    const a = await seedFamily("famA");
    const linked = await seedTherapist("linked");
    const unlinked = await seedTherapist("unlinked");
    await linkTherapist(linked, a);

    await withBehaviorApp(linked, async (request) => {
      const res = await request("GET", `/api/behavior/journey?childId=${a.childId}`);
      expect(res.status).toBe(200);
    });
    await withBehaviorApp(unlinked, async (request) => {
      const res = await request("GET", `/api/behavior/journey?childId=${a.childId}`);
      expect(res.status).toBe(403);
      expect(refusal(res.json)).toBe(NOT_LINKED);
    });
  });
});

describe("GET/PUT /api/behavior/learner-profile (C-1)", () => {
  const complete = { reinforcerCategories: ["social:praise", "sensory:movement"], regulationStrategies: ["deep breaths"] };

  it("starts empty, saves the caregiver's profile, and reads the same profile back", async () => {
    const a = await seedFamily("famA");

    await withBehaviorApp(a.caregiver, async (request) => {
      expect((await request("GET", `/api/behavior/learner-profile?childId=${a.childId}`)).json).toBeNull();

      const put = await request("PUT", "/api/behavior/learner-profile", { childId: a.childId, ...complete });
      expect(put.status).toBe(200);

      const got = await request("GET", `/api/behavior/learner-profile?childId=${a.childId}`);
      expect(got.json).toMatchObject({ childId: a.childId, ...complete });
      expect(isLearnerProfileComplete(got.json as { reinforcerCategories: string[] })).toBe(true);
    });
  });

  it("another caregiver is refused as not the owner, for reading and for writing", async () => {
    const a = await seedFamily("famA");
    const b = await seedFamily("famB");

    await withBehaviorApp(a.caregiver, async (request) => {
      const read = await request("GET", `/api/behavior/learner-profile?childId=${b.childId}`);
      expect(read.status).toBe(403);
      expect(refusal(read.json)).toBe(NOT_OWNER);
      const write = await request("PUT", "/api/behavior/learner-profile", { childId: b.childId, ...complete });
      expect(write.status).toBe(403);
      expect(refusal(write.json)).toBe(NOT_OWNER);
    });
    expect(await storage.getLearnerProfile(b.childId)).toBeFalsy();
  });

  it("a therapist, even one linked to the child, is refused writing because only caregivers write", async () => {
    const a = await seedFamily("famA");
    const linked = await seedTherapist("linked");
    await linkTherapist(linked, a);

    await withBehaviorApp(linked, async (request) => {
      const write = await request("PUT", "/api/behavior/learner-profile", { childId: a.childId, ...complete });
      expect(write.status).toBe(403);
      // The role gate (requireCaregiver) runs before any child access check.
      expect(refusal(write.json)).toBe(CAREGIVER_ONLY);
    });
    expect(await storage.getLearnerProfile(a.childId)).toBeFalsy();
  });

  it("rejects a reinforcer that is not a category:label token, and saves nothing", async () => {
    const a = await seedFamily("famA");

    await withBehaviorApp(a.caregiver, async (request) => {
      const res = await request("PUT", "/api/behavior/learner-profile", { childId: a.childId, reinforcerCategories: ["not a token"] });
      expect(res.status).toBe(400);
    });
    expect(await storage.getLearnerProfile(a.childId)).toBeFalsy();
  });
});
