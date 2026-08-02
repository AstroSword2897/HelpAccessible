/** Polite live region for lesson/game/speak feedback (screen readers). */
export function TabletLiveRegion({ message }: { message: string }) {
  return (
    <div className="sr-only" aria-live="polite" aria-atomic="true" data-testid="tablet-live-region">
      {message}
    </div>
  );
}
