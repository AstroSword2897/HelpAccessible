import { afterEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { assertServiceTokenPolicy } from "../src/serviceAuth";
import { createMemoryStore } from "../src/store";

const TOKEN = "unit-test-service-token";

describe("service token", () => {
  it("rejects /v1 requests without the configured token", async () => {
    const app = createApp({ serviceToken: TOKEN });
    expect((await request(app).get("/v1/boards")).status).toBe(401);
    expect((await request(app).get("/v1/boards").set("X-Auxel-Service-Token", "wrong")).status).toBe(401);
    expect((await request(app).get("/v1/boards").set("X-Auxel-Service-Token", TOKEN)).status).toBe(200);
  });

  it("keeps /health and /ready open for probes", async () => {
    const app = createApp({ serviceToken: TOKEN });
    expect((await request(app).get("/health")).status).toBe(200);
    expect((await request(app).get("/ready")).status).toBe(200);
  });
});

describe("assertServiceTokenPolicy", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("refuses to boot in production without a token", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => assertServiceTokenPolicy(undefined)).toThrow(/AAC_SERVICE_TOKEN/);
  });

  it("treats AUXEL_ENV=production as production", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("AUXEL_ENV", "production");
    expect(() => assertServiceTokenPolicy(undefined)).toThrow(/AAC_SERVICE_TOKEN/);
  });

  it("allows a missing token outside production and any token in production", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("AUXEL_ENV", "");
    expect(() => assertServiceTokenPolicy(undefined)).not.toThrow();
    vi.stubEnv("NODE_ENV", "production");
    expect(() => assertServiceTokenPolicy(TOKEN)).not.toThrow();
  });
});

describe("memory store dedupe", () => {
  it("scopes clientEventId dedupe to the child", async () => {
    const store = createMemoryStore();
    const event = { clientEventId: "same-id", eventType: "mode_switch", payload: {}, occurredAt: new Date().toISOString() };
    const a = await store.ingest(1, [{ ...event, childId: 1 }]);
    const b = await store.ingest(2, [{ ...event, childId: 2 }]);
    const again = await store.ingest(1, [{ ...event, childId: 1 }]);
    expect(a.accepted).toBe(1);
    expect(b.accepted).toBe(1);
    expect(again.deduped).toBe(1);
    expect(await store.list(2)).toHaveLength(1);
  });
});
