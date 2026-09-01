import { afterEach, describe, expect, it } from "vitest";
import { assertObjectStorePolicy } from "./objectStorePolicy";

describe("assertObjectStorePolicy", () => {
  const prev = { ...process.env };

  afterEach(() => {
    process.env = { ...prev };
  });

  it("no-ops outside production", () => {
    process.env.NODE_ENV = "test";
    delete process.env.OBJECT_STORE_BUCKET;
    expect(() => assertObjectStorePolicy()).not.toThrow();
  });

  it("requires OBJECT_STORE_BUCKET in production", () => {
    process.env.NODE_ENV = "production";
    delete process.env.OBJECT_STORE_BUCKET;
    expect(() => assertObjectStorePolicy()).toThrow(/OBJECT_STORE_BUCKET/);
  });
});
