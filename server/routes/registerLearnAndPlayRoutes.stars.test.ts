/** @vitest-environment node */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { withApp } from "./learnAndPlayTestHarness";

async function seedCaregiverChild() {
  const mem = storage as MemoryStorage;
  const caregiver = await mem.createUser({
    email: `stars-caregiver-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`,
    passwordHash: "x",
    name: "Caregiver",
    role: "caregiver",
  } as Parameters<MemoryStorage["createUser"]>[0]);
  const child = await mem.createChildProfile({
    userId: caregiver.id,
    name: "Kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  return { caregiver, child };
}

beforeAll(() => {
  mswServer.close();
});

afterAll(() => {
  mswServer.listen({ onUnhandledRequest: "error" });
});

beforeEach(() => {
  resetStorageForTests();
});

describe("GET /api/learn-and-play/stars", () => {
  it("returns 200 with balance for owning caregiver", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const mem = storage as MemoryStorage;
    await mem.recordLapStarDelta({ childId: child.id, delta: 3, reason: "test" });

    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const stars = await request("GET", `/api/learn-and-play/stars?childId=${child.id}`);
      expect(stars.status).toBe(200);
      expect(stars.json).toMatchObject({ childId: child.id, balance: 3 });
    });
  });

  it("returns 401 without a session", async () => {
    const { child } = await seedCaregiverChild();
    await withApp(null, async (request) => {
      const stars = await request("GET", `/api/learn-and-play/stars?childId=${child.id}`);
      expect(stars.status).toBe(401);
    });
  });

  it("returns 403 when caregiver does not own the child", async () => {
    const { child } = await seedCaregiverChild();
    const mem = storage as MemoryStorage;
    const other = await mem.createUser({
      email: `stars-other-${Date.now()}@example.com`,
      passwordHash: "x",
      name: "Other",
      role: "caregiver",
    } as Parameters<MemoryStorage["createUser"]>[0]);

    await withApp({ ...other, role: "caregiver" }, async (request) => {
      const stars = await request("GET", `/api/learn-and-play/stars?childId=${child.id}`);
      expect(stars.status).toBe(403);
    });
  });

  it("maps missing lap_star_ledger (42P01) to 503 STAR_LEDGER_UNAVAILABLE", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const spy = vi.spyOn(storage, "getLapStarBalance").mockRejectedValue(
      Object.assign(new Error('relation "lap_star_ledger" does not exist'), { code: "42P01" }),
    );
    try {
      await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
        const stars = await request("GET", `/api/learn-and-play/stars?childId=${child.id}`);
        expect(stars.status).toBe(503);
        expect(stars.json).toMatchObject({
          error: {
            code: "STAR_LEDGER_UNAVAILABLE",
            message: expect.stringContaining("062_lap_star_ledger"),
          },
        });
      });
    } finally {
      spy.mockRestore();
    }
  });

  it("maps unexpected ledger query failures to 500 STAR_LEDGER_QUERY_FAILED", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const spy = vi.spyOn(storage, "getLapStarBalance").mockRejectedValue(
      Object.assign(new Error("connection reset"), { code: "ECONNRESET" }),
    );
    try {
      await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
        const stars = await request("GET", `/api/learn-and-play/stars?childId=${child.id}`);
        expect(stars.status).toBe(500);
        expect(stars.json).toMatchObject({
          error: { code: "STAR_LEDGER_QUERY_FAILED", message: "Failed to load star balance" },
        });
      });
    } finally {
      spy.mockRestore();
    }
  });
});
