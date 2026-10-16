/**
 * Removes this device's copies of account data after the account is deleted (S3-3): every
 * `auxel*` key in localStorage and sessionStorage (tablet event queue, active child, boards, Learn &
 * Play state, drafts) and the app's IndexedDB databases (voice telemetry, trial outbox, play-comm
 * drafts). Best effort: a storage that throws or a database that's blocked doesn't stop the rest.
 */
export const DEVICE_DATABASES = ["voice_telemetry_outbox", "lap_trial_outbox", "auxel_play_comm_v1"] as const;
const KEY_PREFIX = "auxel";

type DeviceStores = {
  local?: Storage;
  session?: Storage;
  indexedDB?: IDBFactory;
};

function clearPrefixed(store: Storage | undefined): void {
  if (!store) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key?.startsWith(KEY_PREFIX)) keys.push(key);
    }
    for (const key of keys) store.removeItem(key);
  } catch {
    // Storage can be unavailable (private mode); nothing to clear.
  }
}

function deleteDatabase(factory: IDBFactory, name: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const request = factory.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
      // Blocked by an open connection: the delete completes once the page reloads.
      request.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearLocalAccountData(stores: DeviceStores = defaultStores()): Promise<void> {
  clearPrefixed(stores.local);
  clearPrefixed(stores.session);
  const factory = stores.indexedDB;
  if (factory) await Promise.all(DEVICE_DATABASES.map((name) => deleteDatabase(factory, name)));
}

function defaultStores(): DeviceStores {
  if (typeof window === "undefined") return {};
  const safe = <T,>(get: () => T): T | undefined => {
    try {
      return get();
    } catch {
      return undefined;
    }
  };
  return {
    local: safe(() => window.localStorage),
    session: safe(() => window.sessionStorage),
    indexedDB: safe(() => window.indexedDB),
  };
}
