import { isProductionRuntime } from "../storage";

/** Production must not start without Redis — behavior rate limits fail closed without REDIS_URL. */
export function assertRedisPolicy(): void {
  if (!isProductionRuntime()) return;
  if (!process.env.REDIS_URL?.trim()) {
    throw new Error(
      "Production Redis policy violated: REDIS_URL is required (behavior rate limits fail closed without Redis).",
    );
  }
}
