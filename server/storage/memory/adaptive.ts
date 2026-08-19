import type {
  InsertAdaptiveAuditEventRow,
  InsertAdaptiveStateSnapshotRow,
  AdaptiveStateSnapshotRow,
  AdaptiveAuditEventRow,
} from "@shared/schema";
import type { AdaptiveAuditEntry, AdaptiveStateSnapshot } from "@shared/adaptive/snapshots";
import { adaptiveAuditEntrySchema, adaptiveStateSnapshotSchema } from "@shared/adaptive/snapshots";
import type { MemoryStorage } from "../MemoryStorage";
import {
  isAdaptiveStorageV2ReadEnabled,
  isAdaptiveStorageV2WriteEnabled,
} from "../adaptiveStorageFlags";
import type { AdaptiveEventRow } from "@shared/schema";
import { ADAPTIVE_EVENT_SCHEMA_VERSION } from "@shared/adaptive/constants";
import type { AdaptiveEventRecord } from "@shared/adaptive/events";
import { adaptiveEventRecordSchema } from "@shared/adaptive/events";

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
  if (isAdaptiveStorageV2ReadEnabled()) {
    const current = store.adaptiveStateCurrent.get(childId);
    if (current) {
      return adaptiveStateSnapshotSchema.parse({
        childId: current.childId,
        schemaVersion: current.schemaVersion,
        sequenceNumber: current.sequenceNumber,
        state: current.state,
        lastEventId: current.lastEventId,
        lastEventType: current.lastEventType,
        createdAtMs: current.updatedAt.getTime(),
      });
    }
  }
  return store.adaptiveStateSnapshots.find((snapshot) => snapshot.childId === childId);
}

export async function listAdaptiveEvents(
  store: MemoryStorage,
  childId: number,
  options?: { limit?: number; offset?: number },
): Promise<AdaptiveEventRow[]> {
  const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
  const offset = Math.max(0, options?.offset ?? 0);
  return store.adaptiveEvents
    .filter((event) => event.childId === childId)
    .sort((a, b) => b.sequenceNumber - a.sequenceNumber || b.id - a.id)
    .slice(offset, offset + limit);
}

/** Dual-read history: V2 uses narrow events + legacy snapshots to keep `{ snapshot, event }` stable. */
export async function listAdaptiveHistoryEntries(
  store: MemoryStorage,
  childId: number,
  options?: { limit?: number; offset?: number },
): Promise<Array<{ snapshot: AdaptiveStateSnapshot; event: AdaptiveEventRecord }>> {
  if (!isAdaptiveStorageV2ReadEnabled()) {
    const [snapshots, audits] = await Promise.all([
      listAdaptiveStateSnapshots(store, childId, options),
      listAdaptiveAuditEvents(store, childId, options),
    ]);
    const snapshotBySequence = new Map(snapshots.map((s) => [s.sequenceNumber, s]));
    return audits
      .map((audit) => {
        const snapshot = snapshotBySequence.get(audit.sequenceNumber);
        if (!snapshot) return null;
        return { snapshot, event: audit.event };
      })
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
  }

  const events = await listAdaptiveEvents(store, childId, options);
  const snapshots = await listAdaptiveStateSnapshots(store, childId, {
    limit: Math.max(200, options?.limit ?? 50),
    offset: 0,
  });
  const snapshotBySequence = new Map(snapshots.map((s) => [s.sequenceNumber, s]));
  return events
    .map((row) => {
      const snapshot = snapshotBySequence.get(row.sequenceNumber);
      if (!snapshot) return null;
      const parsed = adaptiveEventRecordSchema.safeParse({
        eventId: row.eventId,
        childId: row.childId,
        schemaVersion: row.schemaVersion,
        origin: row.origin,
        eventType: row.eventType,
        payload: row.payload,
        sequenceNumber: row.sequenceNumber,
        serverTimestampMs: row.serverTimestampMs,
      });
      if (!parsed.success) return null;
      return { snapshot, event: parsed.data };
    })
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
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

    if (isAdaptiveStorageV2WriteEnabled()) {
      const eventPayload =
        built.audit.event && typeof built.audit.event === "object" && "payload" in built.audit.event
          ? ((built.audit.event as { payload?: Record<string, unknown> }).payload ?? {})
          : {};
      const origin =
        built.audit.event && typeof built.audit.event === "object" && "origin" in built.audit.event
          ? String((built.audit.event as { origin?: string }).origin ?? "system")
          : "system";
      const serverTimestampMs =
        built.audit.event && typeof built.audit.event === "object" && "serverTimestampMs" in built.audit.event
          ? Number((built.audit.event as { serverTimestampMs?: number }).serverTimestampMs ?? Date.now())
          : Date.now();

      store.adaptiveEvents = store.adaptiveEvents.filter((e) => e.eventId !== args.eventId);
      store.adaptiveEvents.unshift({
        id: store.nextAdaptiveEventId++,
        childId: args.childId,
        sequenceNumber: nextSequenceNumber,
        eventId: args.eventId,
        eventType: built.eventType,
        schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
        origin,
        payload: eventPayload,
        serverTimestampMs,
        createdAt: new Date(),
      });

      store.adaptiveStateCurrent.set(args.childId, {
        childId: args.childId,
        sequenceNumber: nextSequenceNumber,
        schemaVersion: built.schemaVersion,
        lastEventId: args.eventId,
        lastEventType: built.eventType,
        state: built.snapshot.state as unknown as Record<string, unknown>,
        landscapeId: built.audit.landscapeId ?? null,
        uiContract: (built.audit.uiContract as unknown as Record<string, unknown>) ?? null,
        updatedAt: new Date(),
      });
    }

    return { applied: true, snapshot: built.snapshot, audit: built.audit };
  });
}
