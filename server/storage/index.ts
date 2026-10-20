export type { IStorage } from "./types";
export { outboxClaimLeaseMs } from "./helpers";
export { isDatabaseConfigured } from "./helpers";
export { DatabaseStorage } from "./DatabaseStorage";
export { MemoryStorage } from "./MemoryStorage";
import { isDatabaseConfigured } from "./helpers";
import { DatabaseStorage } from "./DatabaseStorage";
import { MemoryStorage } from "./MemoryStorage";
import type { IStorage } from "./types";
import { isProductionEnv } from "@shared/service-auth/policy";

/** Production (or AUXEL_ENV=production) must never silently use MemoryStorage. */
export function isProductionRuntime(): boolean {
  // One definition for every process (auth-service applies the database TLS policy with the same rule).
  return isProductionEnv(process.env);
}

export function createStorage(): IStorage {
  if (process.env.NODE_ENV === "test") return new MemoryStorage();
  if (isDatabaseConfigured) return new DatabaseStorage();
  if (isProductionRuntime()) {
    throw new Error(
      "Production refuses MemoryStorage: set DATABASE_URL (or unset NODE_ENV/AUXEL_ENV=production for local memory mode).",
    );
  }
  return new MemoryStorage();
}

/** Call before listen — loud fail if production somehow selected memory. */
export function assertStoragePolicy(): void {
  if (!isProductionRuntime()) return;
  if (!isDatabaseConfigured) {
    throw new Error(
      "Production storage policy violated: DATABASE_URL is required (MemoryStorage is banned).",
    );
  }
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
