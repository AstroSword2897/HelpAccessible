import { describe, expect, it } from "vitest";
import { MemoryStorage } from "./MemoryStorage";

describe("synthetic pool (memory)", () => {
  it("provisions, leases, and releases without colliding", async () => {
    const store = new MemoryStorage();
    const result = await store.provisionSyntheticPool("SyntheticPass12!");
    expect(result.upserted).toBe(12);
    const first = await store.leaseSyntheticAccount("returning");
    expect(first?.status).toBe("leased");
    const second = await store.leaseSyntheticAccount("returning");
    expect(second?.id).not.toBe(first?.id);
    await store.releaseSyntheticAccount(first!.publicId);
    const again = await store.getSyntheticAccountByPublicId(first!.publicId);
    expect(again?.status).toBe("idle");
  });
});
