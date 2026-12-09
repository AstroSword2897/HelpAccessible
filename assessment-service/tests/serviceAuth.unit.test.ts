import { spawn } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { DEFAULT_PORT } from "../src/config";
import { assertServiceTokenPolicy } from "../src/serviceAuth";
import { FIXED_FORM_ITEMS } from "@shared/assessment/fixedForm";

const TOKEN = "assessment-test-token-0123";
const H = "X-Auxel-Service-Token";

const validSubmission = {
  childId: 5,
  domainScores: {
    communication: 2,
    social: 2,
    adaptive: 2,
    play: 2,
    physical: 2,
    advanced: 2,
  },
  itemResponses: FIXED_FORM_ITEMS.map((item) => ({ itemCode: item.itemCode, response: 2 })),
};

describe("assessment-service token (AUD-11)", () => {
  it("rejects every /v1 route without the token, with a wrong token, and with an empty token", async () => {
    const app = createApp({ serviceToken: TOKEN });
    const calls = [
      () => request(app).get("/v1/skill-assessments/latest?childId=5"),
      () => request(app).post("/v1/skill-assessments").send(validSubmission),
      () => request(app).post("/v1/assessment/analyze").send({}),
      () => request(app).get("/v1/assessment/item-bank"),
    ];
    for (const call of calls) {
      expect((await call()).status).toBe(401);
      expect((await call().set(H, "x".repeat(TOKEN.length))).status).toBe(401);
      expect((await call().set(H, "")).status).toBe(401);
    }
  });

  it("serves /v1 with the right token and keeps /health and /ready open", async () => {
    const app = createApp({ serviceToken: TOKEN });
    const created = await request(app).post("/v1/skill-assessments").set(H, TOKEN).send(validSubmission);
    expect(created.status).toBe(201);
    expect((await request(app).get("/v1/skill-assessments/latest?childId=5").set(H, TOKEN)).status).toBe(200);
    expect((await request(app).get("/health")).status).toBe(200);
    expect((await request(app).get("/ready")).status).toBe(200);
  });

  it("refuses to boot without a token unless the dev escape is used on loopback", () => {
    expect(() => assertServiceTokenPolicy(undefined, "127.0.0.1", {})).toThrow(/ASSESSMENT_SERVICE_TOKEN is required/);
    expect(() => assertServiceTokenPolicy(undefined, "0.0.0.0", { NODE_ENV: "staging" })).toThrow(/is required/);
    expect(assertServiceTokenPolicy(undefined, "127.0.0.1", { AUXEL_ALLOW_UNAUTHENTICATED_SERVICES: "1" })).toBe("unauthenticated-dev");
    expect(assertServiceTokenPolicy(TOKEN, "0.0.0.0", { NODE_ENV: "production" })).toBe("token");
  });

  it("defaults to port 4004 so it no longer collides with inference-service on 4003", () => {
    expect(DEFAULT_PORT).toBe(4004);
  });

  it("entry point exits non-zero without a token", async () => {
    const result = await new Promise<{ code: number | null; out: string }>((resolve) => {
      const p = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
        cwd: path.resolve(__dirname, ".."),
        env: { PATH: process.env.PATH, PORT: "18598" },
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
    expect(result.out).toMatch(/ASSESSMENT_SERVICE_TOKEN is required/);
  }, 20000);
});
