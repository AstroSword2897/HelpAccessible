import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertStoragePolicy,
  createStorage,
  isProductionRuntime,
  MemoryStorage,
  DatabaseStorage,
} from "./index";
import { isDatabaseConfigured } from "./helpers";

describe("storage production policy (P0.1)", () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevAuxel = process.env.AUXEL_ENV;
  const prevDb = process.env.DATABASE_URL;

  afterEach(() => {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevAuxel === undefined) delete process.env.AUXEL_ENV;
    else process.env.AUXEL_ENV = prevAuxel;
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
  });

  it("isProductionRuntime respects NODE_ENV and AUXEL_ENV", () => {
    process.env.NODE_ENV = "development";
    delete process.env.AUXEL_ENV;
    expect(isProductionRuntime()).toBe(false);
    process.env.AUXEL_ENV = "production";
    expect(isProductionRuntime()).toBe(true);
  });

  it("createStorage uses MemoryStorage in test", () => {
    process.env.NODE_ENV = "test";
    expect(createStorage()).toBeInstanceOf(MemoryStorage);
  });

  it("assertStoragePolicy throws in production without DATABASE_URL (module loaded without one, as at boot)", async () => {
    // isDatabaseConfigured is fixed when server/db loads, so load a fresh copy with DATABASE_URL unset; otherwise
    // a CI job that sets DATABASE_URL would never exercise the refusal.
    vi.resetModules();
    vi.stubEnv("DATABASE_URL", undefined);
    vi.stubEnv("AUXEL_ENV", undefined);
    try {
      // Loading storage in production without a database is itself refused (createStorage bans MemoryStorage).
      vi.stubEnv("NODE_ENV", "production");
      await expect(import("./index")).rejects.toThrow(/Production refuses MemoryStorage/);
      // And the startup check refuses too, for a process whose storage module loaded before production was set.
      vi.resetModules();
      vi.stubEnv("NODE_ENV", "test");
      const policy = await import("./index");
      expect((await import("./helpers")).isDatabaseConfigured).toBe(false);
      vi.stubEnv("NODE_ENV", "production");
      expect(() => policy.assertStoragePolicy()).toThrow(/DATABASE_URL is required/);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});
