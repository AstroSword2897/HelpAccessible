/** @vitest-environment node */
/**
 * S3-3: MemoryStorage account deletion leaves nothing that refers to the deleted family anywhere in
 * the store, and keeps every row of another family. Rows come from real IStorage calls plus one
 * synthetic A row and B row in every array collection, so collections added later are covered too.
 */
import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../MemoryStorage";

type Row = Record<string, unknown>;

/** Every value in the store (depth-limited) that refers to one of the ids. */
function references(store: MemoryStorage, userId: number, childIds: number[]): string[] {
  const found: string[] = [];
  const kids = new Set(childIds);
  const visit = (value: unknown, path: string, depth: number) => {
    if (depth > 4 || value === null || typeof value !== "object" || value instanceof Date) return;
    if (value instanceof Map) {
      for (const [k, v] of value) {
        if ((path.endsWith("users") && k === userId) || (path.endsWith("childProfiles") && kids.has(k as number))) found.push(`${path}[${String(k)}]`);
        visit(v, `${path}[${String(k)}]`, depth + 1);
      }
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((v, i) => visit(v, `${path}[${i}]`, depth + 1));
      return;
    }
    const row = value as Row;
    for (const f of ["childId", "child_id"]) if (kids.has(row[f] as number)) found.push(`${path}.${f}`);
    for (const f of ["userId", "user_id", "caregiverId", "recipientId", "actorUserId", "updatedByUserId"]) if (row[f] === userId) found.push(`${path}.${f}`);
    for (const [k, v] of Object.entries(row)) visit(v, `${path}.${k}`, depth + 1);
  };
  for (const [name, value] of Object.entries(store)) visit(value, name, 0);
  return found;
}

async function family(storage: MemoryStorage, label: string) {
  const user = await storage.createUser({ email: `${label}-${Math.random()}@example.com`, passwordHash: "h", name: label, role: "caregiver" });
  const child = await storage.createChildProfile({ userId: user.id, name: `${label}-kid`, avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
  await storage.createSession({ userId: user.id, token: `${label}-${Math.random()}`, expiresAt: new Date(Date.now() + 60_000) } as never);
  await storage.createSessionLog({ childId: child.id, eventType: "communication", details: `${label} said hi` } as never);
  await storage.ingestTabletEvents(child.id, [
    { childId: child.id, clientEventId: `${label}-e1`, eventType: "communication_tap", payload: { text: "hi" }, occurredAt: new Date() } as never,
  ]);
  await storage.appendCarePlanItems(child.id, [{ interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", title: "t", caregiverAction: "a" } as never]);
  await storage.insertCrisisEvent({ childId: child.id, riskLevel: "low", triggerPayload: {} } as never);
  await storage.insertOutboxEvent({ eventId: `${label}-${Math.random()}`, aggregateType: "behavior_event", aggregateId: "1", eventType: "x", payload: { childId: child.id } } as never);
  return { userId: user.id, childId: child.id };
}

describe("MemoryStorage.deleteAccountData (S3-3)", () => {
  it("removes every reference to the deleted family and keeps the other family whole", async () => {
    const storage = new MemoryStorage();
    const a = await family(storage, "A");
    const b = await family(storage, "B");
    // One synthetic row per array collection for each family.
    for (const [name, value] of Object.entries(storage)) {
      if (!Array.isArray(value)) continue;
      value.push({ id: 900_001, childId: a.childId, userId: a.userId, synthetic: name }, { id: 900_002, childId: b.childId, userId: b.userId, synthetic: name });
    }
    const bBefore = references(storage, b.userId, [b.childId]).length;

    await storage.deleteAccountData(a.userId, []);

    expect(references(storage, a.userId, [a.childId])).toEqual([]);
    expect(references(storage, b.userId, [b.childId]).length).toBe(bBefore);
    expect(await storage.getUserById(b.userId)).toBeDefined();
    expect(await storage.getChildProfile(b.childId)).toBeDefined();
  });

  it("records a tombstone with the account's children, once, and none for an account that never existed (S3-4)", async () => {
    const storage = new MemoryStorage();
    const a = await family(storage, "A");
    await family(storage, "B");

    await storage.deleteAccountData(a.userId, []);
    await storage.deleteAccountData(a.userId, []);
    await storage.deleteAccountData(2_000_000_000, []);

    const tombstones = await storage.listAccountDeletions();
    expect(tombstones.map(({ accountId, childIds, reason }) => ({ accountId, childIds, reason }))).toEqual([
      { accountId: a.userId, childIds: [a.childId], reason: "user_request" },
    ]);
  });

  it("clears a deleted user's reference on another family's row instead of deleting the row", async () => {
    const storage = new MemoryStorage();
    const a = await family(storage, "A");
    const b = await family(storage, "B");
    const auditRows = ((storage as unknown as Row).lapThemePrefAudit as Row[] | undefined) ?? [];
    const shared: Row = { id: 77, childId: b.childId, actorUserId: a.userId };
    (storage as unknown as Row).lapThemeAuditProbe = [shared];
    void auditRows;

    await storage.deleteAccountData(a.userId, []);

    expect((storage as unknown as Row).lapThemeAuditProbe).toEqual([{ id: 77, childId: b.childId, actorUserId: null }]);
  });
});
