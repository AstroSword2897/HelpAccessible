/**
 * Feature flags for storage dual-write / dual-read (Epic A).
 * Rollback: unset or set to 0/false → legacy tables only for reads; dual-write still safe when V2 write on.
 */
export function isAdaptiveStorageV2WriteEnabled(): boolean {
  const v = process.env.ADAPTIVE_STORAGE_V2_WRITE?.trim().toLowerCase();
  if (v === "0" || v === "false" || v === "off") return false;
  // Default ON for new deploys once migration 040 is applied; tests can force off.
  if (v === undefined || v === "") return true;
  return v === "1" || v === "true" || v === "on";
}

export function isAdaptiveStorageV2ReadEnabled(): boolean {
  const v = process.env.ADAPTIVE_STORAGE_V2?.trim().toLowerCase();
  return v === "1" || v === "true" || v === "on";
}

/** Write a full snapshot checkpoint every N sequences (A5 path). */
export function adaptiveCheckpointEvery(): number {
  const n = Number(process.env.ADAPTIVE_CHECKPOINT_EVERY ?? 50);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 50;
}
