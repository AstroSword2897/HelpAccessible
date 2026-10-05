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

  it("compare-and-set writes only when state and startedAt still match what was read", async () => {
    const store = new MemoryStorage();
    const { child } = await makeChild(store, "cas");
    const startedAt = new Date("2026-01-01T00:00:00Z");
    const ended = { state: "ENDING" as const, endReason: "timeout" as const, startedAt, lastHeartbeatAt: startedAt, endedAt: startedAt };
    await store.upsertPlaytimeSessionState(child.id, ended);

    const read = { state: "ENDING" as const, startedAt };
    const restarted = new Date("2026-01-01T00:30:00Z");
    // Another request restarts the session after `read` was taken.
    await store.upsertPlaytimeSessionState(child.id, {
      state: "STARTING",
      endReason: null,
      startedAt: restarted,
      lastHeartbeatAt: restarted,
      endedAt: null,
    });

    expect(await store.updatePlaytimeSessionStateIfUnchanged(child.id, read, { ...ended, state: "COMPLETED" })).toBeNull();
    expect((await store.getPlaytimeSession(child.id))?.state).toBe("STARTING");

    const current = { state: "STARTING" as const, startedAt: new Date(restarted.getTime()) };
    const ok = await store.updatePlaytimeSessionStateIfUnchanged(child.id, current, {
      state: "ACTIVE",
      endReason: null,
      startedAt: restarted,
      lastHeartbeatAt: restarted,
      endedAt: null,
    });
    expect(ok?.state).toBe("ACTIVE");
  });

  it("compare-and-set with no row read creates it once; a second create sees the row and refuses", async () => {
    const store = new MemoryStorage();
    const { child } = await makeChild(store, "cas-new");
    const write = { state: "STARTING" as const, endReason: null, startedAt: new Date(), lastHeartbeatAt: new Date(), endedAt: null };
    expect((await store.updatePlaytimeSessionStateIfUnchanged(child.id, null, write))?.state).toBe("STARTING");
    expect(await store.updatePlaytimeSessionStateIfUnchanged(child.id, null, write)).toBeNull();
  });

  it("a required-activity mark does not invalidate a compare-and-set version", async () => {
    const store = new MemoryStorage();
    const { child } = await makeChild(store, "cas-mark");
    const startedAt = new Date("2026-01-01T00:00:00Z");
    await store.upsertPlaytimeSessionState(child.id, {
      state: "ACTIVE",
      endReason: null,
      startedAt,
      lastHeartbeatAt: startedAt,
      endedAt: null,
      requiredSubdomainIds: ["mot_gross"],
      completedRequiredSubdomainIds: [],
    });
    expect(await store.markPlaytimeRequiredActivityComplete(child.id, "mot_gross")).toBe(true);
    const row = await store.updatePlaytimeSessionStateIfUnchanged(
      child.id,
      { state: "ACTIVE", startedAt },
      { state: "ACTIVE", endReason: null, startedAt, lastHeartbeatAt: new Date(), endedAt: null },
    );
    expect(row?.completedRequiredSubdomainIds).toEqual(["mot_gross"]);
  });
});
