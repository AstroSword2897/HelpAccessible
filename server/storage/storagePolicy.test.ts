import { afterEach, describe, expect, it } from "vitest";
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

  it("assertStoragePolicy throws in production without DATABASE_URL", () => {
    process.env.NODE_ENV = "production";
    delete process.env.AUXEL_ENV;
    delete process.env.DATABASE_URL;
    // isDatabaseConfigured is evaluated at module load from db.ts — skip if DB is configured in env
    if (isDatabaseConfigured) {
      expect(() => assertStoragePolicy()).not.toThrow();
      return;
    }
    expect(() => assertStoragePolicy()).toThrow(/DATABASE_URL is required/);
  });
});
