/** @vitest-environment node */
/** Plan 2.2: the rule-effectiveness route answers only the operator token; everyone else sees no route. */
import express from "express";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { MemoryStorage } from "../storage/MemoryStorage";
import { registerRuleEffectivenessRoutes } from "./registerRuleEffectivenessRoutes";

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
afterEach(() => vi.unstubAllEnvs());

async function get(token?: string) {
  const app = express();
  registerRuleEffectivenessRoutes(app, new MemoryStorage());
  const srv = app.listen(0);
  try {
    const { port } = srv.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/api/behavior/rule-effectiveness`, {
      headers: token ? { "x-auxel-operator-token": token } : {},
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  } finally {
    srv.close();
  }
}

describe("GET /api/behavior/rule-effectiveness (plan 2.2)", () => {
  it("is absent (404) when no operator token is configured, whatever is sent", async () => {
    vi.stubEnv("OPERATOR_API_TOKEN", "");
    expect((await get("anything")).status).toBe(404);
  });

  it.each([undefined, "wrong-token-123", "operator-secret-12"])("is absent (404) for a missing or wrong token: %s", async (token) => {
    vi.stubEnv("OPERATOR_API_TOKEN", "operator-secret-123");
    const res = await get(token);
    expect(res.status).toBe(404);
    expect(res.body).not.toHaveProperty("weeks");
  });

  it("answers the operator with closed weeks, windows and flags, stating its denominators and wording", async () => {
    vi.stubEnv("OPERATOR_API_TOKEN", "operator-secret-123");
    const res = await get("operator-secret-123");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ weeks: [], windows: [], flags: [] });
    expect(res.body.denominators).toHaveProperty("stallRate");
    expect(String(res.body.wording)).toMatch(/associated with/);
  });
});
