import { describe, expect, it } from "vitest";
import {
  DEV_UNAUTHENTICATED_FLAG,
  MIN_SERVICE_TOKEN_LENGTH,
  assertServiceTokenPolicy,
  isLoopbackHost,
} from "./policy";

const base = { serviceName: "demo-service", tokenEnvName: "DEMO_SERVICE_TOKEN" };
const GOOD = "t".repeat(MIN_SERVICE_TOKEN_LENGTH);

describe("assertServiceTokenPolicy (fail closed)", () => {
  it("refuses to start without a token by default, on any host and any environment", () => {
    for (const host of ["0.0.0.0", "127.0.0.1", "::"]) {
      for (const env of [{}, { NODE_ENV: "development" }, { NODE_ENV: "staging" }, { NODE_ENV: "production" }]) {
        expect(() => assertServiceTokenPolicy({ ...base, token: undefined, host, env })).toThrow(/DEMO_SERVICE_TOKEN is required/);
      }
    }
  });

  it("treats an empty or whitespace token as missing", () => {
    expect(() => assertServiceTokenPolicy({ ...base, token: "   ", host: "127.0.0.1", env: {} })).toThrow(/is required/);
  });

  it("rejects a token shorter than the minimum length", () => {
    const short = "s".repeat(MIN_SERVICE_TOKEN_LENGTH - 1);
    expect(() => assertServiceTokenPolicy({ ...base, token: short, host: "0.0.0.0", env: {} })).toThrow(/at least/);
  });

  it("accepts a token of the minimum length on a public bind, in production", () => {
    expect(assertServiceTokenPolicy({ ...base, token: GOOD, host: "0.0.0.0", env: { NODE_ENV: "production" } })).toBe("token");
  });

  it("allows the explicit dev escape only on a loopback bind outside production", () => {
    const env = { [DEV_UNAUTHENTICATED_FLAG]: "1", NODE_ENV: "development" };
    expect(assertServiceTokenPolicy({ ...base, token: undefined, host: "127.0.0.1", env })).toBe("unauthenticated-dev");
    expect(assertServiceTokenPolicy({ ...base, token: undefined, host: "localhost", env })).toBe("unauthenticated-dev");
    expect(() => assertServiceTokenPolicy({ ...base, token: undefined, host: "0.0.0.0", env })).toThrow(/loopback/);
  });

  it("ignores the dev escape in production (NODE_ENV or AUXEL_ENV)", () => {
    for (const env of [
      { [DEV_UNAUTHENTICATED_FLAG]: "1", NODE_ENV: "production" },
      { [DEV_UNAUTHENTICATED_FLAG]: "1", AUXEL_ENV: "production" },
    ]) {
      expect(() => assertServiceTokenPolicy({ ...base, token: undefined, host: "127.0.0.1", env })).toThrow(/production/);
    }
  });

  it("only accepts the exact value 1 for the dev escape", () => {
    for (const v of ["true", "yes", "0", ""]) {
      const env = { [DEV_UNAUTHENTICATED_FLAG]: v };
      expect(() => assertServiceTokenPolicy({ ...base, token: undefined, host: "127.0.0.1", env })).toThrow(/is required/);
    }
  });
});

describe("isLoopbackHost", () => {
  it("recognises loopback names and rejects wildcard or public binds", () => {
    expect(["127.0.0.1", "::1", "localhost", "127.0.0.2"].every(isLoopbackHost)).toBe(true);
    expect(["0.0.0.0", "::", "", "10.0.0.5", "example.com"].some(isLoopbackHost)).toBe(false);
  });
});
