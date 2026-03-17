/**
 * In-memory prompt cache.
 * Prompts rarely change, so we load them once at startup
 * and serve subsequent reads from RAM (~100× faster than a DB query).
 */
import type { Prompt } from "@shared/schema";

let cache: Prompt[] | null = null;
let loadedAt: number | null = null;
const TTL_MS = 5 * 60 * 1000; // refresh every 5 minutes

export async function getCachedPrompts(loader: () => Promise<Prompt[]>): Promise<Prompt[]> {
  const now = Date.now();
  if (cache && loadedAt && now - loadedAt < TTL_MS) return cache;
  cache = await loader();
  loadedAt = now;
  return cache;
}

export function invalidatePromptCache(): void {
  cache = null;
  loadedAt = null;
}
