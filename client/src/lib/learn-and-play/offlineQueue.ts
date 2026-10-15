import type { TrialResult } from "@shared/learn-and-play";
import { classifyIngestStatus, type IngestStatus } from "@/lib/tabletEventDelivery";

/**
 * Learn & Play trial outbox (S5-3, VERIFY-5; docs/backlog/S5-3-learn-and-play-outbox.md).
 * Stores: `trials` waiting to be delivered, `failed` (the server will never accept them; counted,
 * kept), `quarantine` (routine-generated trials: never posted, never deleted), and `delivered` (ids
 * only, newest 2000) so a trial isn't sent twice after it has left the queue. Delivery follows the
 * S5-1 acknowledgement rules (lib/tabletEventDelivery.ts).
 */
const DB_NAME = "lap_trial_outbox";
const DB_VERSION = 2;
const PENDING = "trials";
const FAILED = "failed";
const QUARANTINE = "quarantine";
const DELIVERED = "delivered";
const DELIVERED_KEPT = 2000;

type FailedTrial = { trialId: string; trial: TrialResult; status: number; failedAt: string };

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const store of [PENDING, FAILED, QUARANTINE]) {
        if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath: "trialId" });
      }
      if (!db.objectStoreNames.contains(DELIVERED)) {
        db.createObjectStore(DELIVERED, { keyPath: "trialId" }).createIndex("deliveredAt", "deliveredAt");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** Routine completion is not skill evidence (V1-2): such trials are held, never sent. */
function isRoutineTrial(trial: TrialResult): boolean {
  return typeof trial.routineSessionId === "string" && trial.routineSessionId.length > 0;
}

async function postTrial(trial: TrialResult): Promise<IngestStatus> {
  try {
    const res = await fetch("/api/learn-and-play/trials", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(trial),
    });
    return res.status;
  } catch {
    return null;
  }
}

/** Moves a trial out of `trials` into another store, atomically. */
async function moveTo(
  db: IDBDatabase,
  store: typeof FAILED | typeof QUARANTINE,
  value: TrialResult | FailedTrial,
  trialId: string,
): Promise<void> {
  const tx = db.transaction([PENDING, store], "readwrite");
  tx.objectStore(store).put(value);
  tx.objectStore(PENDING).delete(trialId);
  await done(tx);
}

/** Removes a delivered trial and remembers its id, keeping only the newest DELIVERED_KEPT ids. */
async function markDelivered(db: IDBDatabase, trialId: string): Promise<void> {
  const tx = db.transaction([PENDING, DELIVERED], "readwrite");
  tx.objectStore(PENDING).delete(trialId);
  const delivered = tx.objectStore(DELIVERED);
  delivered.put({ trialId, deliveredAt: Date.now() });
  const count = await request(delivered.count());
  let excess = count - DELIVERED_KEPT;
  if (excess > 0) {
    const cursor = delivered.index("deliveredAt").openCursor();
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (!c || excess <= 0) return;
      c.delete();
      excess -= 1;
      c.continue();
    };
  }
  await done(tx);
}

/** Applies the acknowledgement rules to one trial already in `trials`; says whether a replay may go on. */
async function deliver(db: IDBDatabase, trial: TrialResult): Promise<"delivered" | "failed" | "auth" | "retry"> {
  const status = await postTrial(trial);
  const kind = classifyIngestStatus(status);
  if (kind === "delivered") {
    await markDelivered(db, trial.trialId);
    return "delivered";
  }
  if (kind === "rejected") {
    const failed: FailedTrial = { trialId: trial.trialId, trial, status: status as number, failedAt: new Date().toISOString() };
    await moveTo(db, FAILED, failed, trial.trialId);
    return "failed";
  }
  return kind; // "auth" | "retry": the trial stays queued
}

/** Idempotent enqueue by trialId; delivers at once when it can. */
export async function enqueueTrial(trial: TrialResult): Promise<"accepted" | "deduped"> {
  if (typeof indexedDB === "undefined") {
    if (!isRoutineTrial(trial)) await postTrial(trial);
    return "accepted";
  }
  const db = await openDb();
  try {
    const stores = [PENDING, FAILED, QUARANTINE, DELIVERED];
    const tx = db.transaction(stores, "readonly");
    const seen = await Promise.all(stores.map((s) => request(tx.objectStore(s).get(trial.trialId))));
    if (seen.some(Boolean)) return "deduped";

    if (isRoutineTrial(trial)) {
      const q = db.transaction(QUARANTINE, "readwrite");
      q.objectStore(QUARANTINE).put(trial);
      await done(q);
      return "accepted";
    }
    const put = db.transaction(PENDING, "readwrite");
    put.objectStore(PENDING).put(trial);
    await done(put);
    await deliver(db, trial);
    return "accepted";
  } finally {
    db.close();
  }
}

export type ReplayResult = { delivered: number; failed: number; quarantined: number; stopped: "auth" | "retry" | null };

let replayInFlight: Promise<ReplayResult> | null = null;

/** Sends every queued trial under the rules. One replay at a time: a second call shares the first. */
export function replayOutbox(): Promise<ReplayResult> {
  replayInFlight ??= runReplay().finally(() => {
    replayInFlight = null;
  });
  return replayInFlight;
}

async function runReplay(): Promise<ReplayResult> {
  const result: ReplayResult = { delivered: 0, failed: 0, quarantined: 0, stopped: null };
  if (typeof indexedDB === "undefined") return result;
  const db = await openDb();
  try {
    const all = db.transaction(PENDING, "readonly").objectStore(PENDING).getAll() as IDBRequest<TrialResult[]>;
    for (const trial of (await request(all)) ?? []) {
      if (isRoutineTrial(trial)) {
        await moveTo(db, QUARANTINE, trial, trial.trialId);
        result.quarantined += 1;
        continue;
      }
      const outcome = await deliver(db, trial);
      if (outcome === "delivered") result.delivered += 1;
      else if (outcome === "failed") result.failed += 1;
      else {
        result.stopped = outcome;
        break;
      }
    }
    return result;
  } finally {
    db.close();
  }
}

/** How many trials wait, failed for good, or are held in quarantine (diagnostics and tests). */
export async function outboxCounts(): Promise<{ pending: number; failed: number; quarantined: number }> {
  if (typeof indexedDB === "undefined") return { pending: 0, failed: 0, quarantined: 0 };
  const db = await openDb();
  try {
    const tx = db.transaction([PENDING, FAILED, QUARANTINE], "readonly");
    const [pending, failed, quarantined] = await Promise.all(
      [PENDING, FAILED, QUARANTINE].map((s) => request(tx.objectStore(s).count())),
    );
    return { pending, failed, quarantined };
  } finally {
    db.close();
  }
}

/** How many delivered trial ids are remembered for duplicate detection (bounded by DELIVERED_KEPT). */
export async function deliveredIdCount(): Promise<number> {
  if (typeof indexedDB === "undefined") return 0;
  const db = await openDb();
  try {
    return await request(db.transaction(DELIVERED, "readonly").objectStore(DELIVERED).count());
  } finally {
    db.close();
  }
}
