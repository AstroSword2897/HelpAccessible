/**
 * OBS-1 §2.3 (registry row 6): a quarantined record reached something that must never use it. Must stay 0 in
 * production; any increment is an alert. In Prometheus: auxel_quarantine_prohibited_use_total{consumer}.
 * `consumer` is a fixed set; the client's replay cannot report until a client beacon is approved (F0.4).
 */
import { metrics, type Counter } from "@opentelemetry/api";

export type QuarantineConsumer = "trials" | "world_ledger" | "replay";

let prohibitedUse: Counter | undefined;

export function recordProhibitedUse(consumer: QuarantineConsumer): void {
  prohibitedUse ??= metrics.getMeter("auxel").createCounter("quarantine.prohibited_use", {
    description: "Quarantined records (routine-generated trials) that reached a consumer which must never use them",
  });
  prohibitedUse.add(1, { consumer });
}
