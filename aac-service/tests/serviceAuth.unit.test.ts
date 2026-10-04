import { spawn } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { assertInferenceClientPolicy, assertServiceTokenPolicy } from "../src/serviceAuth";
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

describe("assertServiceTokenPolicy (fail closed)", () => {
  it("refuses to boot without a token in any environment, including compose defaults and staging", () => {
    for (const env of [{}, { NODE_ENV: "development" }, { NODE_ENV: "staging" }, { NODE_ENV: "production" }, { AUXEL_ENV: "production" }]) {
      expect(() => assertServiceTokenPolicy(undefined, "0.0.0.0", env)).toThrow(/AAC_SERVICE_TOKEN is required/);
      expect(() => assertServiceTokenPolicy(undefined, "127.0.0.1", env)).toThrow(/AAC_SERVICE_TOKEN is required/);
    }
  });

  it("allows the explicit dev escape only on loopback outside production", () => {
    const dev = { AUXEL_ALLOW_UNAUTHENTICATED_SERVICES: "1", NODE_ENV: "development" };
    expect(assertServiceTokenPolicy(undefined, "127.0.0.1", dev)).toBe("unauthenticated-dev");
    expect(() => assertServiceTokenPolicy(undefined, "0.0.0.0", dev)).toThrow(/loopback/);
  });

  it("accepts a configured token in production on a public bind", () => {
    expect(assertServiceTokenPolicy(TOKEN, "0.0.0.0", { NODE_ENV: "production" })).toBe("token");
  });

  it("requires INFERENCE_SERVICE_TOKEN when inference is enabled", () => {
    const env = { AAC_INFERENCE_ENABLED: "true" };
    expect(() => assertInferenceClientPolicy(env)).toThrow(/INFERENCE_SERVICE_TOKEN/);
    expect(() => assertInferenceClientPolicy({ ...env, INFERENCE_SERVICE_TOKEN: "short" })).toThrow(/at least/);
    expect(() => assertInferenceClientPolicy({ ...env, INFERENCE_SERVICE_TOKEN: TOKEN })).not.toThrow();
    expect(() => assertInferenceClientPolicy({})).not.toThrow();
  });
});

describe("aac-service entry point", () => {
  it("exits non-zero under compose defaults (no token, 0.0.0.0)", async () => {
    const result = await new Promise<{ code: number | null; out: string }>((resolve) => {
      const p = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
        cwd: path.resolve(__dirname, ".."),
        env: { PATH: process.env.PATH, PORT: "18599", LISTEN_HOST: "0.0.0.0" },
      });
      let out = "";
      p.stdout.on("data", (d) => (out += d));
      p.stderr.on("data", (d) => (out += d));
      const t = setTimeout(() => p.kill("SIGKILL"), 15000);
      p.on("exit", (code) => {
        clearTimeout(t);
        resolve({ code, out });
      });
    });
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/AAC_SERVICE_TOKEN is required/);
  }, 20000);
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
