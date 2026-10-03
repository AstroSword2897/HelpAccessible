export type StoredTabletEvent = {
  id: number;
  childId: number;
  clientEventId: string;
  eventType: string;
  payload: Record<string, unknown>;
  occurredAt: string;
  catalogVersion?: string;
};

export type IngestResult = { accepted: number; deduped: number; events: StoredTabletEvent[] };

export interface TabletEventStore {
  ingest(childId: number, events: Omit<StoredTabletEvent, "id">[]): Promise<IngestResult>;
  list(
    childId: number,
    opts?: { limit?: number; offset?: number; eventType?: string },
  ): Promise<StoredTabletEvent[]>;
}

export function createMemoryStore(): TabletEventStore {
  const rows: StoredTabletEvent[] = [];
  let seq = 1;
  return {
    async ingest(childId, events) {
      let accepted = 0;
      let deduped = 0;
      const out: StoredTabletEvent[] = [];
      for (const e of events) {
        // Dedupe per child: one child's clientEventId must never collide with (or mask) another's.
        const existing = rows.find((r) => r.childId === childId && r.clientEventId === e.clientEventId);
        if (existing) {
          deduped += 1;
          out.push(existing);
          continue;
        }
        const row: StoredTabletEvent = { ...e, id: seq++, childId };
        rows.push(row);
        accepted += 1;
        out.push(row);
      }
      return { accepted, deduped, events: out };
    },
    async list(childId, opts) {
      const limit = Math.max(1, Math.min(200, opts?.limit ?? 50));
      const offset = Math.max(0, opts?.offset ?? 0);
      return rows
        .filter((r) => r.childId === childId && (!opts?.eventType || r.eventType === opts.eventType))
        .sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : -1) || b.id - a.id)
        .slice(offset, offset + limit);
    },
  };
}
