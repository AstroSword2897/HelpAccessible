/** @vitest-environment node */
/**
 * Gate V: required-activity tracking on Postgres (DatabaseStorage). The completion mark is a single
 * conditional UPDATE, so concurrent trials and stale state writes must never lose a completion.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DatabaseStorage, resetStorageForTests, setStorageForTests, storage } from "../../server/storage";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

async function makeChild() {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const user = await storage.createUser({ email: `req-${stamp}@example.com`, passwordHash: "h", name: "C", role: "caregiver" });
  return storage.createChildProfile({
    userId: user.id,
    name: `req-${stamp}`,
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
}

async function startSession(childId: number, required: string[]) {
  const now = new Date();
  return storage.upsertPlaytimeSessionState(childId, {
    state: "ACTIVE",
    endReason: null,
    startedAt: now,
    lastHeartbeatAt: now,
    endedAt: null,
    requiredSubdomainIds: required,
    completedRequiredSubdomainIds: [],
  });
}

describeSystem("required activities (Postgres)", () => {
  beforeAll(() => {
    process.env.NODE_ENV = "test";
    setStorageForTests(new DatabaseStorage());
  });
  afterAll(() => resetStorageForTests());

  it("marks a required subdomain once; replays and non-required subdomains are no-ops", async () => {
    const child = await makeChild();
    await startSession(child.id, ["a", "b"]);

    expect(await storage.markPlaytimeRequiredActivityComplete(child.id, "a")).toBe(true);
    expect(await storage.markPlaytimeRequiredActivityComplete(child.id, "a")).toBe(false);
    expect(await storage.markPlaytimeRequiredActivityComplete(child.id, "zzz")).toBe(false);

    const row = await storage.getPlaytimeSession(child.id);
    expect(row?.completedRequiredSubdomainIds).toEqual(["a"]);
  });

  it("concurrent marks for different subdomains are all recorded (no lost update)", async () => {
    const child = await makeChild();
    const required = ["s1", "s2", "s3", "s4", "s5", "s6"];
    await startSession(child.id, required);

    const results = await Promise.all(required.map((id) => storage.markPlaytimeRequiredActivityComplete(child.id, id)));
    expect(results.every(Boolean)).toBe(true);

    const row = await storage.getPlaytimeSession(child.id);
    expect([...(row?.completedRequiredSubdomainIds ?? [])].sort()).toEqual([...required].sort());
  });

  it("concurrent duplicate marks for the same subdomain record it exactly once", async () => {
    const child = await makeChild();
    await startSession(child.id, ["only"]);

    const results = await Promise.all(Array.from({ length: 8 }, () => storage.markPlaytimeRequiredActivityComplete(child.id, "only")));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await storage.getPlaytimeSession(child.id))?.completedRequiredSubdomainIds).toEqual(["only"]);
  });

  it("a state write that omits the lists does not erase a recorded completion", async () => {
    const child = await makeChild();
    const started = await startSession(child.id, ["a"]);
    await storage.markPlaytimeRequiredActivityComplete(child.id, "a");

    // e.g. a heartbeat or end built from a read taken before the mark
    await storage.upsertPlaytimeSessionState(child.id, {
      state: "ACTIVE",
      endReason: null,
      startedAt: started.startedAt,
      lastHeartbeatAt: new Date(),
      endedAt: null,
    });
    expect((await storage.getPlaytimeSession(child.id))?.completedRequiredSubdomainIds).toEqual(["a"]);
  });

  it("does not mark anything when the session is not live", async () => {
    const child = await makeChild();
    const now = new Date();
    await storage.upsertPlaytimeSessionState(child.id, {
      state: "COMPLETED",
      endReason: "abandonment",
      startedAt: now,
      lastHeartbeatAt: now,
      endedAt: now,
      requiredSubdomainIds: ["a"],
      completedRequiredSubdomainIds: [],
    });
    expect(await storage.markPlaytimeRequiredActivityComplete(child.id, "a")).toBe(false);
    expect(await storage.markPlaytimeRequiredActivityComplete((await makeChild()).id, "a")).toBe(false);
  });

  it("compare-and-set refuses a write from a stale read (a /start landed first) and keeps the new session", async () => {
    const child = await makeChild();
    const ended = await storage.upsertPlaytimeSessionState(child.id, {
      state: "ENDING",
      endReason: "timeout",
      startedAt: new Date(Date.now() - 600_000),
      lastHeartbeatAt: new Date(Date.now() - 60_000),
      endedAt: new Date(Date.now() - 60_000),
    });
    const read = { state: "ENDING" as const, startedAt: ended.startedAt };
    const restarted = await storage.upsertPlaytimeSessionState(child.id, {
      state: "STARTING",
      endReason: null,
      startedAt: new Date(),
      lastHeartbeatAt: new Date(),
      endedAt: null,
    });

    const stale = await storage.updatePlaytimeSessionStateIfUnchanged(child.id, read, {
      state: "COMPLETED",
      endReason: "timeout",
      startedAt: ended.startedAt,
      lastHeartbeatAt: ended.lastHeartbeatAt,
      endedAt: ended.endedAt,
    });
    expect(stale).toBeNull();
    const row = await storage.getPlaytimeSession(child.id);
    expect(row?.state).toBe("STARTING");
    expect(row?.startedAt?.getTime()).toBe(restarted.startedAt?.getTime());

    // The version read back from Postgres matches, so a current write goes through.
    const fresh = await storage.updatePlaytimeSessionStateIfUnchanged(
      child.id,
      { state: "STARTING", startedAt: row!.startedAt },
      { state: "ACTIVE", endReason: null, startedAt: row!.startedAt, lastHeartbeatAt: new Date(), endedAt: null },
    );
    expect(fresh?.state).toBe("ACTIVE");
  });

  it("compare-and-set: of two concurrent writes from the same read, exactly one wins", async () => {
    const child = await makeChild();
    const started = await startSession(child.id, []);
    const read = { state: "ACTIVE" as const, startedAt: started.startedAt };
    const end = (endReason: "completion" | "abandonment") =>
      storage.updatePlaytimeSessionStateIfUnchanged(child.id, read, {
        state: "COMPLETED",
        endReason,
        startedAt: started.startedAt,
        lastHeartbeatAt: started.lastHeartbeatAt,
        endedAt: new Date(),
      });
    const results = await Promise.all([end("completion"), end("abandonment")]);
    expect(results.filter((r) => r !== null)).toHaveLength(1);
  });

  it("compare-and-set with no row read inserts once; the second insert is refused", async () => {
    const child = await makeChild();
    const write = { state: "STARTING" as const, endReason: null, startedAt: new Date(), lastHeartbeatAt: new Date(), endedAt: null };
    const results = await Promise.all([
      storage.updatePlaytimeSessionStateIfUnchanged(child.id, null, write),
      storage.updatePlaytimeSessionStateIfUnchanged(child.id, null, write),
    ]);
    expect(results.filter((r) => r !== null)).toHaveLength(1);
  });

  it("a required-activity mark does not invalidate a compare-and-set version", async () => {
    const child = await makeChild();
    const started = await startSession(child.id, ["a"]);
    await storage.markPlaytimeRequiredActivityComplete(child.id, "a");
    const row = await storage.updatePlaytimeSessionStateIfUnchanged(
      child.id,
      { state: "ACTIVE", startedAt: started.startedAt },
      { state: "ACTIVE", endReason: null, startedAt: started.startedAt, lastHeartbeatAt: new Date(), endedAt: null },
    );
    expect(row?.completedRequiredSubdomainIds).toEqual(["a"]);
  });
});
