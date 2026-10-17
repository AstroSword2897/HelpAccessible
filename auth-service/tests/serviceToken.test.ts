/**
 * B6: auth-service answers /v1/* only to the main app (service token), binds where it is told, and refuses
 * to start without a token unless it is local development on loopback.
 */
import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { assertServiceTokenPolicy, SERVICE_TOKEN_HEADER } from "../src/serviceAuth";
import { resolveListenHost } from "../src/listenHost";

const TOKEN = "auth-service-test-token-0123";
const lookup = async () => ({ userId: 7, email: "caregiver@example.com", role: "caregiver" as const });
const cookie = `auxel_session=${"a".repeat(64)}`;

describe("auth-service service token (B6)", () => {
  const app = createApp({ lookup, serviceToken: TOKEN });

  it("refuses /v1/session/verify without the token, or with a wrong one", async () => {
    for (const headers of [{}, { [SERVICE_TOKEN_HEADER]: "x".repeat(TOKEN.length) }, { [SERVICE_TOKEN_HEADER]: "" }]) {
      const res = await request(app).post("/v1/session/verify").set(headers).set("Cookie", cookie);
      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({ code: "unauthorized", message: "service token required" });
    }
  });

  it("verifies the session when the main app sends the token", async () => {
    const res = await request(app).post("/v1/session/verify").set(SERVICE_TOKEN_HEADER, TOKEN).set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ userId: 7, role: "caregiver" });
  });

  it("keeps the probes open", async () => {
    expect((await request(app).get("/health")).status).toBe(200);
  });
});

describe("auth-service boot policy (B6)", () => {
  it("refuses to start without a token on a non-loopback bind", () => {
    expect(() => assertServiceTokenPolicy(undefined, "0.0.0.0", {})).toThrow(/AUTH_SERVICE_TOKEN/);
  });

  it("refuses a token shorter than 16 characters", () => {
    expect(() => assertServiceTokenPolicy("short", "0.0.0.0", {})).toThrow(/16/);
  });

  it("allows no token only for local development on loopback, never in production", () => {
    expect(assertServiceTokenPolicy(undefined, "127.0.0.1", { AUXEL_ALLOW_UNAUTHENTICATED_SERVICES: "1" })).toBe("unauthenticated-dev");
    expect(() =>
      assertServiceTokenPolicy(undefined, "127.0.0.1", { AUXEL_ALLOW_UNAUTHENTICATED_SERVICES: "1", NODE_ENV: "production" }),
    ).toThrow(/production/);
    expect(assertServiceTokenPolicy(TOKEN, "0.0.0.0", {})).toBe("token");
  });

  it("binds loopback by default and LISTEN_HOST when set", () => {
    expect(resolveListenHost({})).toBe("127.0.0.1");
    expect(resolveListenHost({ LISTEN_HOST: "0.0.0.0" })).toBe("0.0.0.0");
  });
});
