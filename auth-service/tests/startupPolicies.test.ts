/**
 * B4 / B4-T: auth-service opens its own PostgreSQL pool and Redis connection, so it refuses to start in
 * production unless both use verified TLS (shared/databaseTlsPolicy.ts, shared/service-auth/transportPolicy.ts).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { DatabaseTlsPolicyError } from "@shared/databaseTlsPolicy";
import { TransportPolicyError } from "@shared/service-auth/transportPolicy";
import { assertDatabaseTlsPolicy, assertTransportPolicy } from "../src/security/databaseTlsPolicy";

const PASSWORD = "fixture-auth-pw";
afterEach(() => vi.restoreAllMocks());
const quiet = () => vi.spyOn(console, "error").mockImplementation(() => undefined);

describe("auth-service startup policies", () => {
  it("does nothing outside production", () => {
    expect(() => assertDatabaseTlsPolicy({ NODE_ENV: "development", DATABASE_URL: "postgresql://u:p@db.example/auth" })).not.toThrow();
  });

  it("refuses a production database without verify-full, and never logs the URL", () => {
    const log = quiet();
    expect(() => assertDatabaseTlsPolicy({ NODE_ENV: "production", DATABASE_URL: `postgresql://u:${PASSWORD}@db.example/auth?sslmode=require` })).toThrow(
      DatabaseTlsPolicyError,
    );
    expect(JSON.stringify(log.mock.calls)).not.toMatch(new RegExp(`${PASSWORD}|db\\.example`));
  });

  it("accepts a production database with verify-full", () => {
    expect(() => assertDatabaseTlsPolicy({ AUXEL_ENV: "production", DATABASE_URL: "postgresql://u:p@db.example/auth?sslmode=verify-full" })).not.toThrow();
  });

  it("refuses plaintext Redis in production and accepts rediss", () => {
    quiet();
    expect(() => assertTransportPolicy({ NODE_ENV: "production", REDIS_URL: "redis://cache.example:6379" })).toThrow(TransportPolicyError);
    expect(() => assertTransportPolicy({ NODE_ENV: "production", REDIS_URL: "rediss://cache.example:6380" })).not.toThrow();
  });
});
