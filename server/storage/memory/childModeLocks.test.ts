import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../MemoryStorage";

async function makeChild(store: MemoryStorage, suffix: string) {
  const user = await store.createUser({
    email: `cml-${suffix}-${Date.now()}-${Math.random()}@ex.com`,
    passwordHash: "h",
    name: "Caregiver",
    role: "caregiver",
  });
  const child = await store.createChildProfile({
    userId: user.id,
    name: "Kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
    sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
  });
  return { user, child };
}

describe("memory childModeLocks", () => {
  it("starts null, sets then clears a lock keyed by token hash", async () => {
    const store = new MemoryStorage();
    const { user, child } = await makeChild(store, "a");

    expect(await store.getChildModeLock("hash-a")).toBeNull();

    const set = await store.setChildModeLock("hash-a", { userId: user.id, childId: child.id });
    expect(set.childId).toBe(child.id);
    expect(set.userId).toBe(user.id);

    const fetched = await store.getChildModeLock("hash-a");
    expect(fetched?.childId).toBe(child.id);

    await store.clearChildModeLock("hash-a");
    expect(await store.getChildModeLock("hash-a")).toBeNull();
  });

  it("re-setting the same token hash updates the same row rather than creating a new one", async () => {
    const store = new MemoryStorage();
    const { user, child } = await makeChild(store, "b");
    const { child: otherChild } = await makeChild(store, "b2");

    const first = await store.setChildModeLock("hash-b", { userId: user.id, childId: child.id });
    const second = await store.setChildModeLock("hash-b", { userId: user.id, childId: otherChild.id });
    expect(second.id).toBe(first.id);
    expect(second.childId).toBe(otherChild.id);
  });

  it("locks for different session tokens never bleed into each other", async () => {
    const store = new MemoryStorage();
    const { user: userA, child: childA } = await makeChild(store, "c1");
    const { user: userB, child: childB } = await makeChild(store, "c2");

    await store.setChildModeLock("hash-c1", { userId: userA.id, childId: childA.id });
    await store.setChildModeLock("hash-c2", { userId: userB.id, childId: childB.id });

    expect((await store.getChildModeLock("hash-c1"))?.childId).toBe(childA.id);
    expect((await store.getChildModeLock("hash-c2"))?.childId).toBe(childB.id);

    await store.clearChildModeLock("hash-c1");
    expect(await store.getChildModeLock("hash-c1")).toBeNull();
    expect((await store.getChildModeLock("hash-c2"))?.childId).toBe(childB.id);
  });
});
