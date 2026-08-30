import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { AAC_CATALOG_VERSION } from "../../shared/aac-service/catalogVersion";

describe("GET /v1/boards", () => {
  it("returns dual-order shape with catalogVersion", async () => {
    const res = await request(createApp()).get("/v1/boards");
    expect(res.status).toBe(200);
    expect(res.body.catalogVersion).toBe(AAC_CATALOG_VERSION);
    expect(Array.isArray(res.body.boards)).toBe(true);
    expect(res.body.boards.length).toBeGreaterThan(0);
    const board = res.body.boards[0];
    expect(board.rankingApplied).toBe(false);
    expect(board.tilesDeterministic).toEqual(board.hotspots);
    expect(board.tilesRanked).toEqual(board.tilesDeterministic);
  });
});

describe("POST /v1/tablet-events", () => {
  it("requires idempotency and returns 200 on replay", async () => {
    const app = createApp();
    const body = {
      childId: 1,
      events: [
        {
          clientEventId: "evt-1",
          eventType: "game_started",
          payload: { catalogVersion: AAC_CATALOG_VERSION },
          occurredAt: new Date().toISOString(),
        },
      ],
    };
    const first = await request(app).post("/v1/tablet-events").set("Idempotency-Key", "evt-1").send(body);
    expect(first.status).toBe(200);
    expect(first.body.accepted).toBe(1);
    const replay = await request(app).post("/v1/tablet-events").set("Idempotency-Key", "evt-1").send(body);
    expect(replay.status).toBe(200);
    expect(replay.body.deduped).toBe(1);
  });
});
