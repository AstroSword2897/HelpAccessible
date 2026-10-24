/**
 * S3-4 §2.6: account deletion metrics (plan 6A.5 starter metrics 4-5; docs/observability/metric-registry.md).
 * Labels are fixed sets: never a user, child or object id. In Prometheus (collector namespace `auxel`):
 * auxel_deletion_jobs_total{state}, auxel_deletion_duration_seconds_*, auxel_deletion_store_ack_total{store,outcome},
 * auxel_deletion_oldest_pending_seconds{store}.
 */
import { metrics, type Counter, type Histogram } from "@opentelemetry/api";

export type DeletionState = "requested" | "rows_deleted" | "complete" | "pending" | "failed";
export type DeletionStore = "object_store" | "voice_embeddings" | "redis_stream";
export type PendingStore = Exclude<DeletionStore, "redis_stream">;

let jobs: Counter | undefined;
let duration: Histogram | undefined;
let storeAck: Counter | undefined;
const oldestPendingSeconds: Record<PendingStore, number> = { object_store: 0, voice_embeddings: 0 };

function ensure(): void {
  if (jobs) return;
  const m = metrics.getMeter("auxel");
  jobs = m.createCounter("deletion.jobs", { description: "Account deletions by stage reached" });
  duration = m.createHistogram("deletion.duration", { description: "Account deletion request duration", unit: "s" });
  storeAck = m.createCounter("deletion.store_ack", {
    description: "Items a store outside the deletion transaction confirmed deleted (success) or did not (failure)",
  });
  m.createObservableGauge("deletion.oldest_pending", {
    description: "Age of the oldest item still waiting for its sweeper, per store (0 when none)",
    unit: "s",
  }).addCallback((obs) => {
    for (const store of Object.keys(oldestPendingSeconds) as PendingStore[]) {
      obs.observe(oldestPendingSeconds[store], { store });
    }
  });
}

export function recordDeletionJob(state: DeletionState): void {
  ensure();
  jobs!.add(1, { state });
}

export function recordDeletionDuration(seconds: number): void {
  ensure();
  duration!.record(Math.max(0, seconds));
}

export function recordDeletionStoreAck(store: DeletionStore, outcome: "success" | "failure", count = 1): void {
  if (count <= 0) return;
  ensure();
  storeAck!.add(count, { store, outcome });
}

/** `oldest`: when the oldest still-pending item was requested, or null when nothing is pending. */
export function setDeletionOldestPending(store: PendingStore, oldest: Date | null, now = new Date()): void {
  ensure();
  oldestPendingSeconds[store] = oldest ? Math.max(0, (now.getTime() - oldest.getTime()) / 1000) : 0;
}
