import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../MemoryStorage";

async function makeChild(store: MemoryStorage, suffix: string) {
  const user = await store.createUser({
    email: `pts-${suffix}-${Date.now()}-${Math.random()}@ex.com`,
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

describe("memory playtimeSessions", () => {
  it("starts null, creates then updates a singleton row per child", async () => {
    const store = new MemoryStorage();
    const { child } = await makeChild(store, "a");

    expect(await store.getPlaytimeSession(child.id)).toBeNull();

    const created = await store.upsertPlaytimeSessionState(child.id, {
      state: "AVAILABLE",
      endReason: null,
      startedAt: null,
      lastHeartbeatAt: null,
      endedAt: null,
    });
    expect(created.state).toBe("AVAILABLE");
    expect(created.childId).toBe(child.id);

    const now = new Date();
    const updated = await store.upsertPlaytimeSessionState(child.id, {
      state: "ACTIVE",
      endReason: null,
      startedAt: now,
      lastHeartbeatAt: now,
      endedAt: null,
    });
    expect(updated.id).toBe(created.id); // same row, not a new one
    expect(updated.state).toBe("ACTIVE");
    expect(updated.startedAt).toEqual(now);

    const fetched = await store.getPlaytimeSession(child.id);
    expect(fetched?.state).toBe("ACTIVE");
  });

  it("rows for different children never bleed into each other", async () => {
    const store = new MemoryStorage();
    const { child: childA } = await makeChild(store, "b1");
    const { child: childB } = await makeChild(store, "b2");

    await store.upsertPlaytimeSessionState(childA.id, {
      state: "ACTIVE",
      endReason: null,
      startedAt: new Date(),
      lastHeartbeatAt: new Date(),
      endedAt: null,
    });

    expect(await store.getPlaytimeSession(childB.id)).toBeNull();
    expect((await store.getPlaytimeSession(childA.id))?.state).toBe("ACTIVE");
  });

  it("a full write overwrites the entire previous shape (dumb persist-only contract)", async () => {
    const store = new MemoryStorage();
    const { child } = await makeChild(store, "c");
    const startedAt = new Date("2026-01-01T00:00:00Z");

    await store.upsertPlaytimeSessionState(child.id, {
      state: "ACTIVE",
      endReason: null,
      startedAt,
      lastHeartbeatAt: startedAt,
      endedAt: null,
    });

    // Caller must pass the full desired shape — omitted fields are written as null, not
    // preserved from the prior row. This is the documented contract, not a bug.
    const row = await store.upsertPlaytimeSessionState(child.id, {
      state: "COMPLETED",
      endReason: "completion",
      startedAt: null,
      lastHeartbeatAt: null,
      endedAt: new Date("2026-01-01T00:10:00Z"),
    });
    expect(row.startedAt).toBeNull();
    expect(row.state).toBe("COMPLETED");
    expect(row.endReason).toBe("completion");
  });
});
