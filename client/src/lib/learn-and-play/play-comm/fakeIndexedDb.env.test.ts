import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";

describe("fake-indexeddb", () => {
  it("provides a real IndexedDB implementation for draft tests", () => {
    expect(typeof indexedDB).toBe("object");
    expect(typeof indexedDB.open).toBe("function");
  });
});
