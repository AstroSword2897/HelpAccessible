import type {
  InsertAdaptiveAuditEventRow,
  InsertAdaptiveStateSnapshotRow,
  AdaptiveStateSnapshotRow,
  AdaptiveAuditEventRow,
} from "@shared/schema";
import type { AdaptiveAuditEntry, AdaptiveStateSnapshot } from "@shared/adaptive/snapshots";
import { adaptiveAuditEntrySchema, adaptiveStateSnapshotSchema } from "@shared/adaptive/snapshots";
import type { MemoryStorage } from "../MemoryStorage";

// Domain: adaptive (MemoryStorage)

/** Serialize per-child transitions so Memory mirrors pg_advisory_xact_lock. */
const adaptiveChildLocks = new Map<number, Promise<unknown>>();

async function withAdaptiveChildLock<T>(childId: number, fn: () => Promise<T>): Promise<T> {
  const previous = adaptiveChildLocks.get(childId) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  adaptiveChildLocks.set(
    childId,
    previous.then(() => gate),
  );
  await previous;
  try {
    return await fn();
  } finally {
    release();
  }
}

export async function createAdaptiveStateSnapshot(
  store: MemoryStorage,
  row: InsertAdaptiveStateSnapshotRow,
): Promise<AdaptiveStateSnapshotRow> {
  const conflict = store.adaptiveStateSnapshots.find(
    (snapshot) => snapshot.childId === row.childId && snapshot.sequenceNumber === row.sequenceNumber,
  );
  if (conflict) {
    throw new Error(
      `duplicate adaptive snapshot childId=${row.childId} sequenceNumber=${row.sequenceNumber}`,
    );
  }
  const created: AdaptiveStateSnapshotRow = {
    id: store.nextAdaptiveStateSnapshotId++,
    childId: row.childId,
    schemaVersion: row.schemaVersion,
    sequenceNumber: row.sequenceNumber,
    snapshot: row.snapshot,
    createdAt: new Date(),
  };
  store.adaptiveStateSnapshots.unshift(created.snapshot);
  return created;
}

export async function getLatestAdaptiveStateSnapshot(
  store: MemoryStorage,
  childId: number,
): Promise<AdaptiveStateSnapshot | undefined> {
  return store.adaptiveStateSnapshots.find((snapshot) => snapshot.childId === childId);
}

export async function listAdaptiveStateSnapshots(
  store: MemoryStorage,
  childId: number,
  options?: { limit?: number; offset?: number },
): Promise<AdaptiveStateSnapshot[]> {
  const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
  const offset = Math.max(0, options?.offset ?? 0);
  const list = store.adaptiveStateSnapshots.filter((snapshot) => snapshot.childId === childId);
  return list.slice(offset, offset + limit);
}

export async function createAdaptiveAuditEvent(
  store: MemoryStorage,
  row: InsertAdaptiveAuditEventRow,
): Promise<AdaptiveAuditEventRow> {
  const conflict = store.adaptiveAuditEvents.find((audit) => audit.event.eventId === row.eventId);
  if (conflict) {
    throw new Error(`duplicate adaptive audit eventId=${row.eventId}`);
  }
  const created: AdaptiveAuditEventRow = {
    id: store.nextAdaptiveAuditEventId++,
    childId: row.childId,
    schemaVersion: row.schemaVersion,
    sequenceNumber: row.sequenceNumber,
    eventId: row.eventId,
    eventType: row.eventType,
    audit: row.audit,
    createdAt: new Date(),
  };
  store.adaptiveAuditEvents.unshift(created.audit);
  return created;
}

export async function listAdaptiveAuditEvents(
  store: MemoryStorage,
  childId: number,
  options?: { limit?: number; offset?: number },
): Promise<AdaptiveAuditEntry[]> {
  const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
  const offset = Math.max(0, options?.offset ?? 0);
  const list = store.adaptiveAuditEvents.filter((audit) => audit.childId === childId);
  return list.slice(offset, offset + limit);
}

export async function createAdaptiveStateTransition(
  store: MemoryStorage,
  args: {
    childId: number;
    eventId: string;
    build: (ctx: {
      previousSnapshot: AdaptiveStateSnapshot | null;
      nextSequenceNumber: number;
    }) => {
      schemaVersion: number;
      eventType: string;
      snapshot: AdaptiveStateSnapshot;
      audit: AdaptiveAuditEntry;
    };
  },
): Promise<{ applied: boolean; snapshot: AdaptiveStateSnapshot; audit: AdaptiveAuditEntry }> {
  return withAdaptiveChildLock(args.childId, async () => {
    const existingAudit = store.adaptiveAuditEvents.find((audit) => audit.event.eventId === args.eventId);
    if (existingAudit) {
      const audit = adaptiveAuditEntrySchema.parse(existingAudit);
      const snap = store.adaptiveStateSnapshots.find(
        (snapshot) =>
          snapshot.childId === args.childId && snapshot.sequenceNumber === existingAudit.sequenceNumber,
      );
      if (!snap) {
        throw new Error(
          `adaptive audit eventId=${args.eventId} exists without matching snapshot sequence=${existingAudit.sequenceNumber}`,
        );
      }
      return {
        applied: false,
        snapshot: adaptiveStateSnapshotSchema.parse(snap),
        audit,
      };
    }

    const previousSnapshot =
      store.adaptiveStateSnapshots.find((snapshot) => snapshot.childId === args.childId) ?? null;
    const nextSequenceNumber = (previousSnapshot?.sequenceNumber ?? 0) + 1;
    const built = args.build({ previousSnapshot, nextSequenceNumber });

    await createAdaptiveStateSnapshot(store, {
      childId: args.childId,
      schemaVersion: built.schemaVersion,
      sequenceNumber: nextSequenceNumber,
      snapshot: built.snapshot,
    });
    await createAdaptiveAuditEvent(store, {
      childId: args.childId,
      schemaVersion: built.schemaVersion,
      sequenceNumber: nextSequenceNumber,
      eventId: args.eventId,
      eventType: built.eventType,
      audit: built.audit,
    });

    return { applied: true, snapshot: built.snapshot, audit: built.audit };
  });
}
