import type { TrialResult } from "@shared/learn-and-play";

const DB_NAME = "lap_trial_outbox";
const STORE = "trials";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "trialId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Idempotent enqueue by trialId — replay safe. */
export async function enqueueTrial(trial: TrialResult): Promise<"accepted" | "deduped"> {
  if (typeof indexedDB === "undefined") {
    await postTrial(trial);
    return "accepted";
  }
  const db = await openDb();
  const existing = await new Promise<TrialResult | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(trial.trialId);
    req.onsuccess = () => resolve(req.result as TrialResult | undefined);
    req.onerror = () => reject(req.error);
  });
  if (existing) {
    db.close();
    return "deduped";
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(trial);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  try {
    await postTrial(trial);
  } catch {
    // stays in outbox for replay
  }
  return "accepted";
}

async function postTrial(trial: TrialResult): Promise<void> {
  const res = await fetch("/api/learn-and-play/trials", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(trial),
  });
  if (!res.ok && res.status !== 404) {
    throw new Error(`trial post failed: ${res.status}`);
  }
}

export async function replayOutbox(): Promise<number> {
  if (typeof indexedDB === "undefined") return 0;
  const db = await openDb();
  const trials = await new Promise<TrialResult[]>((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => resolve((req.result as TrialResult[]) ?? []);
    req.onerror = () => reject(req.error);
  });
  let replayed = 0;
  for (const trial of trials) {
    try {
      await postTrial(trial);
      replayed += 1;
    } catch {
      /* keep for later */
    }
  }
  db.close();
  return replayed;
}
