export type { IStorage } from "./types";
export { outboxClaimLeaseMs } from "./helpers";
export { isDatabaseConfigured } from "./helpers";
export { DatabaseStorage } from "./DatabaseStorage";
export { MemoryStorage } from "./MemoryStorage";
import { isDatabaseConfigured } from "./helpers";
import { DatabaseStorage } from "./DatabaseStorage";
import { MemoryStorage } from "./MemoryStorage";
import type { IStorage } from "./types";

export function createStorage(): IStorage {
  if (process.env.NODE_ENV === "test") return new MemoryStorage();
  return isDatabaseConfigured ? new DatabaseStorage() : new MemoryStorage();
}

export let storage: IStorage = createStorage();

export function resetStorageForTests() {
  if (process.env.NODE_ENV !== "test") return;
  storage = new MemoryStorage();
}

/** System / Postgres integration tests: swap singleton to DatabaseStorage when DATABASE_URL is set. */
export function setStorageForTests(next: IStorage) {
  if (process.env.NODE_ENV !== "test") return;
  storage = next;
}
