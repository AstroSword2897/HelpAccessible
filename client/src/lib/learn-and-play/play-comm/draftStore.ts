/**
 * IndexedDB draft persistence for play-comm composer.
 * DB: auxel_play_comm_v1 — key: draft:{childId}:{sessionId}
 * Clear only on successful send or explicit discard (callers).
 */

export const PLAY_COMM_DRAFT_DB = "auxel_play_comm_v1" as const;
export const PLAY_COMM_DRAFT_STORE = "drafts" as const;
export const PLAY_COMM_DRAFT_DEBOUNCE_MS = 250 as const;

export interface PlayCommDraft {
  /** IndexedDB key — always `draft:{childId}:{sessionId}`. */
  key: string;
  childId: string;
  sessionId: string;
  /** Free-typed text segment (no mic). */
  typedText: string;
  /** Ordered Core 40 symbol ids added to the draft. */
  symbolIds: string[];
  updatedAt: string;
}

export function draftKey(childId: string, sessionId: string): string {
  return `draft:${childId}:${sessionId}`;
}

export function emptyDraft(childId: string, sessionId: string): PlayCommDraft {
  return {
    key: draftKey(childId, sessionId),
    childId,
    sessionId,
    typedText: "",
    symbolIds: [],
    updatedAt: new Date().toISOString(),
  };
}

export function draftHasContent(draft: PlayCommDraft | null | undefined): boolean {
  if (!draft) return false;
  return draft.typedText.trim().length > 0 || draft.symbolIds.length > 0;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("indexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(PLAY_COMM_DRAFT_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PLAY_COMM_DRAFT_STORE)) {
        db.createObjectStore(PLAY_COMM_DRAFT_STORE, { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("indexedDB open failed"));
  });
}

export async function loadDraft(childId: string, sessionId: string): Promise<PlayCommDraft | null> {
  const key = draftKey(childId, sessionId);
  try {
    const db = await openDb();
    try {
      return await new Promise<PlayCommDraft | null>((resolve, reject) => {
        const tx = db.transaction(PLAY_COMM_DRAFT_STORE, "readonly");
        const req = tx.objectStore(PLAY_COMM_DRAFT_STORE).get(key);
        req.onsuccess = () => resolve((req.result as PlayCommDraft | undefined) ?? null);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return memoryGet(key);
  }
}

export async function saveDraftNow(draft: PlayCommDraft): Promise<void> {
  const record: PlayCommDraft = {
    ...draft,
    key: draftKey(draft.childId, draft.sessionId),
    updatedAt: new Date().toISOString(),
  };
  memorySet(record);
  try {
    const db = await openDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(PLAY_COMM_DRAFT_STORE, "readwrite");
        tx.objectStore(PLAY_COMM_DRAFT_STORE).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    /* memory fallback already set */
  }
}

export async function clearDraft(childId: string, sessionId: string): Promise<void> {
  const key = draftKey(childId, sessionId);
  memoryDelete(key);
  try {
    const db = await openDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(PLAY_COMM_DRAFT_STORE, "readwrite");
        tx.objectStore(PLAY_COMM_DRAFT_STORE).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    /* ignore */
  }
}

type DebounceEntry = { timer: ReturnType<typeof setTimeout>; draft: PlayCommDraft };

const pending = new Map<string, DebounceEntry>();

/** Debounced persist (default 250ms). Flushes prior pending write for the same key. */
export function scheduleSaveDraft(
  draft: PlayCommDraft,
  debounceMs: number = PLAY_COMM_DRAFT_DEBOUNCE_MS,
): void {
  const key = draftKey(draft.childId, draft.sessionId);
  const existing = pending.get(key);
  if (existing) clearTimeout(existing.timer);
  const next: PlayCommDraft = {
    ...draft,
    key,
    updatedAt: new Date().toISOString(),
  };
  memorySet(next);
  const timer = setTimeout(() => {
    pending.delete(key);
    void saveDraftNow(next);
  }, debounceMs);
  pending.set(key, { timer, draft: next });
}

/** Flush any pending debounced save for this draft key. */
export async function flushDraftSave(childId: string, sessionId: string): Promise<void> {
  const key = draftKey(childId, sessionId);
  const entry = pending.get(key);
  if (!entry) return;
  clearTimeout(entry.timer);
  pending.delete(key);
  await saveDraftNow(entry.draft);
}

/** Test helper — drop in-memory + pending timers. */
export function resetDraftStoreForTests(): void {
  for (const entry of pending.values()) clearTimeout(entry.timer);
  pending.clear();
  memoryClear();
}

const memory = new Map<string, PlayCommDraft>();

function memoryGet(key: string): PlayCommDraft | null {
  return memory.get(key) ?? null;
}

function memorySet(draft: PlayCommDraft): void {
  memory.set(draft.key, draft);
}

function memoryDelete(key: string): void {
  memory.delete(key);
}

function memoryClear(): void {
  memory.clear();
}
