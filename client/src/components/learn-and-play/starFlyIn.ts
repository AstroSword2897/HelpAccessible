/**
 * Safe star fly-in: never strobes/flashes.
 * Reduced-motion or always-safe → no particles (instant collect).
 */
export function runStarFlyIn(_fromEl: Element | null, _toEl: Element | null): void {
  if (typeof window === "undefined") return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced) return;
  // Intentionally no flashing keyframes — photosensitivity-safe no-op placeholder.
}
