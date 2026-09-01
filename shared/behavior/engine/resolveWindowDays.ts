import { z } from "zod";

/** Aligns with behavior API query schema (7–90 days). */
export const windowDaysSchema = z.number().int().min(7).max(90);

export function parseSupportedWindowDays(value: unknown, fallback: number): number {
  const parsed = windowDaysSchema.safeParse(value);
  return parsed.success ? parsed.data : fallback;
}

/**
 * Resolve analysis window length.
 * Valid `explicit` wins over `config`; invalid explicit falls back to valid config, then `fallback`.
 */
export function resolveWindowDays(args: {
  explicit?: number;
  config?: number;
  fallback?: number;
}): number {
  const fallback = args.fallback ?? 28;

  if (args.explicit !== undefined) {
    const explicit = windowDaysSchema.safeParse(args.explicit);
    if (explicit.success) return explicit.data;
    if (args.config !== undefined) {
      const fromConfig = windowDaysSchema.safeParse(args.config);
      if (fromConfig.success) return fromConfig.data;
    }
    return fallback;
  }

  return parseSupportedWindowDays(args.config, fallback);
}
