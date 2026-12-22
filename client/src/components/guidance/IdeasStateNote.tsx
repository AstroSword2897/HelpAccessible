/**
 * V1-13: the ideas section's words when there is no idea to list (loading, failed, or empty with resting ideas).
 * Shared by Overview's "What to do next" and the ABC Log, so both say the same thing.
 */
import type { IdeasViewState } from "@/lib/ideasState";

export function IdeasStateNote({ state, onRetry }: { state: Exclude<IdeasViewState, { kind: "available" }>; onRetry: () => void }) {
  if (state.kind === "loading") {
    return (
      <p role="status" className="type-support max-w-prose">
        Checking for new ideas…
      </p>
    );
  }
  if (state.kind === "failed") {
    return (
      <div role="alert" className="space-y-2">
        <p className="type-support max-w-prose">We couldn't load ideas right now. Your plan and your logs are safe.</p>
        <button
          type="button"
          onClick={onRetry}
          className="min-h-11 rounded-xl border border-border bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
        >
          Try again
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-2" role="status">
      <p className="type-support max-w-prose">{state.message}</p>
      {state.resting.length > 0 ? (
        <ul className="space-y-1">
          {state.resting.map((line) => (
            <li key={line} className="type-support max-w-prose">
              {line}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
