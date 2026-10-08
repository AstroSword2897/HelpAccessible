import { api, VOICE_TELEMETRY_MAX_DELAY_MS, type VoiceAnalyticsEventInput } from "@shared/routes";

/**
 * Durable delivery for voice telemetry (AUX-60). Each event is stamped with a clientEventId and
 * occurredAt, stored, and sent until the server accepts or refuses it. The server records a
 * (childId, clientEventId) once (migration 072), so re-sending after an unknown outcome is safe.
 * The sender and the store are injectable, so delivery can be pointed at another endpoint later.
 *
 * Envelopes belong to the signed-in account that queued them. The server attributes an event to the
 * account of the session that sends it (and an event without childId to that account's default child),
 * so an event must never be sent by another account: on a shared tablet that would record it against
 * the wrong child, or be refused. Switching account deletes the other account's envelopes; while no
 * one is signed in nothing is sent.
 */

const DB_NAME = "voice_telemetry_outbox";
const STORE = "events";
/** Stored with every envelope; an envelope with another version is dropped on read. 2 adds `owner`. */
export const VOICE_TELEMETRY_ENVELOPE_VERSION = 2;
/** Beyond this many queued envelopes the oldest are dropped, so an outage can't grow storage without bound. */
export const VOICE_TELEMETRY_MAX_QUEUED = 500;
const RETRY_BASE_MS = 2_000;
const RETRY_MAX_MS = 5 * 60 * 1000;

export type QueuedVoiceEvent = VoiceAnalyticsEventInput & { clientEventId: string; occurredAt: string };

export interface VoiceTelemetryEnvelope {
  version: typeof VOICE_TELEMETRY_ENVELOPE_VERSION;
  clientEventId: string;
  /** The signed-in account (user id) that queued the event; only that account ever sends it. */
  owner: string;
  /** Failed send attempts; envelopes that failed more often are sent after fresh ones. */
  attempts: number;
  event: QueuedVoiceEvent;
}

/** delivered: stored (or already stored) by the server. rejected: refused for good. retry: try later. */
export type VoiceTelemetrySendOutcome = "delivered" | "rejected" | "retry";
export type VoiceTelemetrySender = (event: QueuedVoiceEvent) => Promise<VoiceTelemetrySendOutcome>;

export interface VoiceTelemetryStore {
  all(): Promise<VoiceTelemetryEnvelope[]>;
  put(envelope: VoiceTelemetryEnvelope): Promise<void>;
  remove(clientEventIds: string[]): Promise<void>;
}

export interface VoiceTelemetryQueue {
  /** Stamps, stores and starts sending the event. Never rejects: telemetry must not block speech. */
  enqueue(event: VoiceAnalyticsEventInput): Promise<QueuedVoiceEvent>;
  flush(): Promise<void>;
  /** Flushes now, when the device comes online and when the page becomes visible. Returns a detach. */
  start(): () => void;
  /**
   * The signed-in account, or null when signed out or not yet known. Setting an account deletes the
   * envelopes other accounts queued and sends this account's; null pauses sending without deleting.
   */
  setOwner(owner: string | null): Promise<void>;
}

export interface VoiceTelemetryQueueOptions {
  send?: VoiceTelemetrySender;
  store?: VoiceTelemetryStore;
  now?: () => number;
  /** Runs `run` after `delayMs`; returns a cancel. */
  setTimer?: (run: () => void, delayMs: number) => () => void;
  /**
   * Account at creation (null: signed out). Omit it when the account isn't known yet; events are then
   * held in memory until the first setOwner call. The app omits it and calls setOwner later.
   */
  owner?: string | null;
}

/**
 * 401 may clear after sign-in, 408 and 429 are transient. Any other 4xx won't succeed on retry:
 * 400 invalid event, 403 no caregiver consent or not the owner, 404 no profile.
 */
export function classifyVoiceTelemetryStatus(status: number): VoiceTelemetrySendOutcome {
  if (status >= 200 && status < 300) return "delivered";
  if (status === 401 || status === 408 || status === 429) return "retry";
  if (status >= 400 && status < 500) return "rejected";
  return "retry";
}

export const postVoiceTelemetryEvent: VoiceTelemetrySender = async (event) => {
  try {
    const res = await fetch(api.voiceAnalytics.event.path, {
      method: api.voiceAnalytics.event.method,
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(event),
    });
    return classifyVoiceTelemetryStatus(res.status);
  } catch {
    return "retry";
  }
};

/** RFC 4122 v4. crypto.randomUUID is missing outside secure contexts (plain-http LAN tablets). */
export function newClientEventId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function requestResult<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export function createIndexedDbVoiceTelemetryStore(factory: IDBFactory): VoiceTelemetryStore {
  const open = (): Promise<IDBDatabase> => {
    const req = factory.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: "clientEventId" });
      }
    };
    return requestResult(req);
  };
  const write = async (apply: (store: IDBObjectStore) => void): Promise<void> => {
    const db = await open();
    try {
      const tx = db.transaction(STORE, "readwrite");
      apply(tx.objectStore(STORE));
      await transactionDone(tx);
    } finally {
      db.close();
    }
  };
  return {
    async all() {
      const db = await open();
      try {
        return (await requestResult(db.transaction(STORE, "readonly").objectStore(STORE).getAll())) as VoiceTelemetryEnvelope[];
      } finally {
        db.close();
      }
    },
    put: (envelope) => write((store) => store.put(envelope)),
    remove: async (ids) => {
      if (ids.length === 0) return;
      await write((store) => ids.forEach((id) => store.delete(id)));
    },
  };
}

/** Lasts for the page only; used where IndexedDB is unavailable (some private-browsing modes). */
export function createMemoryVoiceTelemetryStore(): VoiceTelemetryStore {
  let rows = new Map<string, VoiceTelemetryEnvelope>();
  return {
    all: async () => [...rows.values()],
    put: async (envelope) => {
      rows = new Map(rows).set(envelope.clientEventId, envelope);
    },
    remove: async (ids) => {
      rows = new Map([...rows].filter(([id]) => !ids.includes(id)));
    },
  };
}

const occurredMs = (envelope: VoiceTelemetryEnvelope): number => Date.parse(envelope.event.occurredAt);

function isLive(envelope: VoiceTelemetryEnvelope, nowMs: number): boolean {
  return envelope.version === VOICE_TELEMETRY_ENVELOPE_VERSION && nowMs - occurredMs(envelope) <= VOICE_TELEMETRY_MAX_DELAY_MS;
}

/** Fewest failed attempts first, then oldest, so one failing event can't block the rest. */
function deliveryOrder(a: VoiceTelemetryEnvelope, b: VoiceTelemetryEnvelope): number {
  return a.attempts - b.attempts || occurredMs(a) - occurredMs(b);
}

const retryDelayMs = (consecutiveFailures: number): number =>
  Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (consecutiveFailures - 1));

const defaultSetTimer = (run: () => void, delayMs: number): (() => void) => {
  const handle = setTimeout(run, delayMs);
  return () => clearTimeout(handle);
};

function defaultStore(): VoiceTelemetryStore {
  return typeof indexedDB === "undefined"
    ? createMemoryVoiceTelemetryStore()
    : createIndexedDbVoiceTelemetryStore(indexedDB);
}

export function createVoiceTelemetryQueue(options: VoiceTelemetryQueueOptions = {}): VoiceTelemetryQueue {
  const send = options.send ?? postVoiceTelemetryEvent;
  const store = options.store ?? defaultStore();
  const now = options.now ?? Date.now;
  const setTimer = options.setTimer ?? defaultSetTimer;
  let consecutiveFailures = 0;
  let blockedUntil = 0;
  let cancelTimer: (() => void) | null = null;
  let running: Promise<void> | null = null;
  let rerun = false;
  let owner: string | null = options.owner ?? null;
  /** False until the account is known: options.owner, or the app's first setOwner call. */
  let resolved = options.owner !== undefined;
  /** The last signed-in account. An event that finishes after it signs out is kept for it. */
  let lastOwner: string | null = owner;
  /** Events from before the account was known, kept in memory for the account that resolves. */
  let unresolvedEvents: QueuedVoiceEvent[] = [];

  const scheduleRetry = (): void => {
    cancelTimer?.();
    cancelTimer = setTimer(() => {
      cancelTimer = null;
      void flush();
    }, Math.max(0, blockedUntil - now()));
  };

  async function drain(): Promise<void> {
    const sendAs = owner;
    if (sendAs === null || now() < blockedUntil) return;
    const envelopes = await store.all();
    // The account changed while the store was being read: the read may already hold the new account's
    // events, which this drain would delete as another account's. setOwner purges and flushes instead.
    if (owner !== sendAs) return;
    const nowMs = now();
    const sendable = (e: VoiceTelemetryEnvelope) => isLive(e, nowMs) && e.owner === sendAs;
    await store.remove(envelopes.filter((e) => !sendable(e)).map((e) => e.clientEventId));
    for (const envelope of envelopes.filter(sendable).sort(deliveryOrder)) {
      if (owner !== sendAs) return; // the account changed mid-drain; setOwner handles the rest
      if ((await send(envelope.event)) === "retry") {
        await store.put({ ...envelope, attempts: envelope.attempts + 1 });
        consecutiveFailures += 1;
        blockedUntil = now() + retryDelayMs(consecutiveFailures);
        scheduleRetry();
        return;
      }
      await store.remove([envelope.clientEventId]);
      consecutiveFailures = 0;
    }
  }

  function flush(): Promise<void> {
    if (running) {
      rerun = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          rerun = false;
          await drain();
        } while (rerun);
      } catch {
        // Storage unavailable; the next enqueue, online or visibility event tries again.
      } finally {
        running = null;
      }
    })();
    return running;
  }

  async function persist(envelope: VoiceTelemetryEnvelope): Promise<void> {
    const existing = await store.all();
    const overflow = existing.length - (VOICE_TELEMETRY_MAX_QUEUED - 1);
    if (overflow > 0) {
      const oldest = [...existing].sort((a, b) => occurredMs(a) - occurredMs(b)).slice(0, overflow);
      await store.remove(oldest.map((e) => e.clientEventId));
    }
    await store.put(envelope);
  }

  /** Stores the event for `account`; if storage fails, makes one direct attempt so it isn't silently lost. */
  async function persistFor(stamped: QueuedVoiceEvent, account: string): Promise<void> {
    try {
      await persist({
        version: VOICE_TELEMETRY_ENVELOPE_VERSION,
        clientEventId: stamped.clientEventId,
        owner: account,
        attempts: 0,
        event: stamped,
      });
    } catch {
      await send(stamped).catch(() => "retry" as const);
    }
  }

  async function enqueue(event: VoiceAnalyticsEventInput): Promise<QueuedVoiceEvent> {
    const stamped: QueuedVoiceEvent = {
      ...event,
      clientEventId: event.clientEventId ?? newClientEventId(),
      occurredAt: event.occurredAt ?? new Date(now()).toISOString(),
    };
    if (!resolved) {
      // The session's account is about to be known: hold the event in memory until then.
      unresolvedEvents = [...unresolvedEvents, stamped].slice(-VOICE_TELEMETRY_MAX_QUEUED);
      return stamped;
    }
    // Signed out: keep the event for the account that just signed out. It is sent if that account
    // signs back in and deleted if another account signs in (setOwner); never sent as anyone else.
    const account = owner ?? lastOwner;
    if (account === null) {
      // No account has used this queue: there is nobody to attribute the event to. One attempt.
      await send(stamped).catch(() => "retry" as const);
      return stamped;
    }
    await persistFor(stamped, account);
    if (owner !== null) await flush();
    return stamped;
  }

  function start(): () => void {
    if (typeof window === "undefined") return () => {};
    const onOnline = () => {
      blockedUntil = 0;
      void flush();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void flush();
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    void flush();
    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
      cancelTimer?.();
    };
  }

  async function setOwner(next: string | null): Promise<void> {
    owner = next;
    resolved = true;
    const held = unresolvedEvents;
    unresolvedEvents = [];
    // Resolved to signed out: the held events had no account and no session could send them.
    if (next === null) return;
    lastOwner = next;
    try {
      const others = (await store.all()).filter((e) => e.owner !== next);
      await store.remove(others.map((e) => e.clientEventId));
    } catch {
      // Storage unavailable: drain also skips and removes other accounts' envelopes.
    }
    // Events from before the account was known belong to this session's account.
    for (const event of held) await persistFor(event, next);
    await flush();
  }

  return { enqueue, flush, start, setOwner };
}

let appQueue: VoiceTelemetryQueue | null = null;

/** The app-wide queue, created and started on first use; events left from an earlier visit are sent then. */
export function getVoiceTelemetryQueue(): VoiceTelemetryQueue {
  if (!appQueue) {
    appQueue = createVoiceTelemetryQueue();
    appQueue.start();
  }
  return appQueue;
}
