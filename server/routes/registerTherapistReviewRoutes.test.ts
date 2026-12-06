/** @vitest-environment node */
/**
 * Consolidation package 5 (docs/behavior/REPORTING_AND_REVIEW.md §1.3, F-08): the therapist review channel. A linked
 * therapist records a finding; the caregiver records a decision; neither changes the care plan or the child's settings.
 */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { linkTherapist, seedFamily, seedTherapist, type JsonResponse, type SessionUser } from "./behaviorTestHarness";
import { registerTherapistReviewRoutes } from "./registerTherapistReviewRoutes";

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => resetStorageForTests());

const mem = () => storage as MemoryStorage;
type Review = { id: number; status: string; openedBy: string; finding: string | null; note: string | null; decision: string | null; interventionId: string | null; carePlanItemId: number | null };

async function withApp(user: SessionUser | undefined, run: (req: (m: string, p: string, b?: unknown) => Promise<JsonResponse>) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser?: SessionUser }).sessionUser = user;
    next();
  });
  registerTherapistReviewRoutes(app, storage);
  const srv = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = srv.address() as { port: number };
  const request = (method: string, path: string, body?: unknown) =>
    new Promise<JsonResponse>((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const r = http.request(
        { hostname: "127.0.0.1", port, path, method, headers: payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : undefined },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            resolve({ status: res.statusCode ?? 0, json: text ? JSON.parse(text) : undefined });
          });
        },
      );
      r.on("error", reject);
      r.end(payload);
    });
  try {
    await run(request);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
}

/** A family whose plan item is ENABLE_REGULATION_MODE, with a linked therapist. */
async function linkedFamily(label: string) {
  const family = await seedFamily(label);
  const therapist = await seedTherapist(`${label}-t`);
  await linkTherapist(therapist, family);
  const [planItem] = await mem().listCarePlanItems(family.childId);
  return { ...family, therapist, planItem };
}

const plansAndProfile = async (childId: number) => ({
  plan: await mem().listCarePlanItems(childId),
  profile: await mem().getChildProfile(childId),
});

describe("caregiver asks for a review", () => {
  it("records a request for the plan item, with no free text, and repeats return the open request", async () => {
    const { caregiver, childId, planItem } = await linkedFamily("rv-request");
    const body = { childId, interventionId: "ENABLE_REGULATION_MODE", carePlanItemId: planItem.id };
    await withApp(caregiver, async (req) => {
      const first = await req("POST", "/api/behavior/reviews/requests", body);
      expect(first.status).toBe(201);
      expect(first.json).toMatchObject({ status: "requested", openedBy: "caregiver", carePlanItemId: planItem.id, finding: null, note: null });
      const again = await req("POST", "/api/behavior/reviews/requests", body);
      expect(again.status).toBe(200);
      expect((again.json as Review).id).toBe((first.json as Review).id);
      expect((await req("POST", "/api/behavior/reviews/requests", { ...body, note: "free text" })).status).toBe(400);
    });
    expect(await mem().listTherapistReviews(childId)).toHaveLength(1);
  });

  it("when a request made at the same moment wins the one-open-request index, returns that request (review of package 5)", async () => {
    const { caregiver, childId } = await linkedFamily("rv-race");
    const realInsert = mem().insertTherapistReview.bind(mem());
    // The other tap's insert lands first; ours then hits the unique index (Postgres 23505).
    const spy = vi.spyOn(mem(), "insertTherapistReview").mockImplementationOnce(async (row) => {
      await realInsert(row);
      throw Object.assign(new Error("duplicate key value violates unique constraint"), { code: "23505" });
    });
    await withApp(caregiver, async (req) => {
      const res = await req("POST", "/api/behavior/reviews/requests", { childId });
      expect(res.status).toBe(200);
      expect(res.json).toMatchObject({ status: "requested" });
    });
    spy.mockRestore();
    expect(await mem().listTherapistReviews(childId)).toHaveLength(1);
  });

  it("refuses another child's plan item (403) and a plan item for another idea (422)", async () => {
    const { caregiver, childId, planItem } = await linkedFamily("rv-request-item");
    const other = await mem().createChildProfile({ userId: caregiver.id, name: "b", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
    await withApp(caregiver, async (req) => {
      expect((await req("POST", "/api/behavior/reviews/requests", { childId: other.id, interventionId: "ENABLE_REGULATION_MODE", carePlanItemId: planItem.id })).status).toBe(403);
      expect((await req("POST", "/api/behavior/reviews/requests", { childId, interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", carePlanItemId: planItem.id })).status).toBe(422);
    });
    expect(await mem().listTherapistReviews(childId)).toEqual([]);
  });

  it("refuses a therapist and another family's caregiver", async () => {
    const { childId, therapist } = await linkedFamily("rv-request-roles");
    const stranger = await seedFamily("rv-request-stranger");
    await withApp(therapist, async (req) => expect((await req("POST", "/api/behavior/reviews/requests", { childId })).status).toBe(403));
    await withApp(stranger.caregiver, async (req) => expect((await req("POST", "/api/behavior/reviews/requests", { childId })).status).toBe(403));
    expect(await mem().listTherapistReviews(childId)).toEqual([]);
  });
});

describe("therapist reviews", () => {
  it("answers an open request; a second answer to it is refused (409)", async () => {
    const { caregiver, childId, therapist, planItem } = await linkedFamily("rv-answer");
    let requestId = 0;
    await withApp(caregiver, async (req) => {
      requestId = ((await req("POST", "/api/behavior/reviews/requests", { childId, interventionId: "ENABLE_REGULATION_MODE", carePlanItemId: planItem.id })).json as Review).id;
    });
    await withApp(therapist, async (req) => {
      const res = await req("POST", `/api/therapist/children/${childId}/reviews`, { requestId, finding: "suggested_change", note: "Try it before dinner instead." });
      expect(res.status).toBe(200);
      expect(res.json).toMatchObject({ id: requestId, status: "reviewed", finding: "suggested_change", note: "Try it before dinner instead.", interventionId: "ENABLE_REGULATION_MODE" });
      expect((await req("POST", `/api/therapist/children/${childId}/reviews`, { requestId, finding: "concern" })).status).toBe(409);
    });
    expect((await mem().getTherapistReview(requestId))?.therapistId).toBe(therapist.id);
  });

  it("can stand alone, and the therapist lists the child's reviews", async () => {
    const { childId, therapist } = await linkedFamily("rv-standalone");
    await withApp(therapist, async (req) => {
      const res = await req("POST", `/api/therapist/children/${childId}/reviews`, { finding: "no_concern" });
      expect(res.status).toBe(201);
      expect(res.json).toMatchObject({ openedBy: "therapist", status: "reviewed", finding: "no_concern" });
      const list = await req("GET", `/api/therapist/children/${childId}/reviews`);
      expect((list.json as { reviews: Review[] }).reviews.map((r) => r.finding)).toEqual(["no_concern"]);
    });
  });

  it("refuses an unlinked therapist, a caregiver, a request of another child, and a note over 1000 characters", async () => {
    const a = await linkedFamily("rv-t-a");
    const b = await linkedFamily("rv-t-b");
    let requestOfB = 0;
    await withApp(b.caregiver, async (req) => {
      requestOfB = ((await req("POST", "/api/behavior/reviews/requests", { childId: b.childId })).json as Review).id;
    });
    const unlinked = await seedTherapist("rv-unlinked");
    await withApp(unlinked, async (req) => expect((await req("POST", `/api/therapist/children/${a.childId}/reviews`, { finding: "concern" })).status).toBe(403));
    await withApp(a.caregiver, async (req) => expect((await req("POST", `/api/therapist/children/${a.childId}/reviews`, { finding: "concern" })).status).toBe(403));
    await withApp(a.therapist, async (req) => {
      expect((await req("POST", `/api/therapist/children/${a.childId}/reviews`, { requestId: requestOfB, finding: "concern" })).status).toBe(404);
      expect((await req("POST", `/api/therapist/children/${a.childId}/reviews`, { finding: "concern", note: "x".repeat(1001) })).status).toBe(400);
    });
    expect(await mem().listTherapistReviews(a.childId)).toEqual([]);
    expect((await mem().getTherapistReview(requestOfB))?.status).toBe("requested");
  });
});

describe("caregiver decides", () => {
  it("records each decision on a review; deciding a request that has no review yet is refused (409)", async () => {
    const { caregiver, childId, therapist } = await linkedFamily("rv-decide");
    let reviewId = 0;
    let requestId = 0;
    await withApp(therapist, async (req) => {
      reviewId = ((await req("POST", `/api/therapist/children/${childId}/reviews`, { finding: "concern", note: "Watch for hunger." })).json as Review).id;
    });
    await withApp(caregiver, async (req) => {
      requestId = ((await req("POST", "/api/behavior/reviews/requests", { childId })).json as Review).id;
      for (const decision of ["agree", "not_now", "discuss"]) {
        const res = await req("POST", `/api/behavior/reviews/${reviewId}/decision`, { decision });
        expect(res.status).toBe(200);
        expect(res.json).toMatchObject({ id: reviewId, decision });
      }
      expect((await req("POST", `/api/behavior/reviews/${requestId}/decision`, { decision: "agree" })).status).toBe(409);
      const list = (await req("GET", `/api/behavior/reviews?childId=${childId}`)).json as { reviews: Review[] };
      expect(list.reviews.map((r) => [r.id, r.status, r.decision])).toEqual([
        [requestId, "requested", null],
        [reviewId, "reviewed", "discuss"],
      ]);
    });
  });

  it("refuses a therapist deciding and another family's caregiver deciding", async () => {
    const { childId, therapist } = await linkedFamily("rv-decide-roles");
    const stranger = await seedFamily("rv-decide-stranger");
    let reviewId = 0;
    await withApp(therapist, async (req) => {
      reviewId = ((await req("POST", `/api/therapist/children/${childId}/reviews`, { finding: "concern" })).json as Review).id;
      expect((await req("POST", `/api/behavior/reviews/${reviewId}/decision`, { decision: "agree" })).status).toBe(403);
    });
    await withApp(stranger.caregiver, async (req) => {
      expect((await req("POST", `/api/behavior/reviews/${reviewId}/decision`, { decision: "agree" })).status).toBe(403);
      expect((await req("GET", `/api/behavior/reviews?childId=${childId}`)).status).toBe(403);
    });
    expect((await mem().getTherapistReview(reviewId))?.decision).toBeNull();
  });
});

describe("a review never changes the care plan or settings (ADR-019)", () => {
  it("leaves the plan and the child's profile exactly as they were through request, review and every decision", async () => {
    const { caregiver, childId, therapist, planItem } = await linkedFamily("rv-no-change");
    const before = await plansAndProfile(childId);
    let requestId = 0;
    await withApp(caregiver, async (req) => {
      requestId = ((await req("POST", "/api/behavior/reviews/requests", { childId, interventionId: "ENABLE_REGULATION_MODE", carePlanItemId: planItem.id })).json as Review).id;
    });
    await withApp(therapist, async (req) => {
      await req("POST", `/api/therapist/children/${childId}/reviews`, { requestId, finding: "suggested_change", note: "Lower the tablet complexity and drop this goal." });
    });
    await withApp(caregiver, async (req) => {
      for (const decision of ["agree", "not_now", "discuss", "agree"]) {
        expect((await req("POST", `/api/behavior/reviews/${requestId}/decision`, { decision })).status).toBe(200);
      }
    });
    expect(await plansAndProfile(childId)).toEqual(before);
  });
});
