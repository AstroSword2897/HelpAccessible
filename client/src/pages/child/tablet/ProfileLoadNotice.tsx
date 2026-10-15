type Props = {
  retrying: boolean;
  onRetry: () => void;
};

/**
 * V1-4: shown when the child's settings failed to load. Talk keeps working on the standard board;
 * Try again refetches the profile.
 */
export function ProfileLoadNotice({ retrying, onRetry }: Props) {
  return (
    <div
      role="status"
      aria-label="Settings"
      className="mx-4 mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2 text-amber-950"
    >
      <p className="text-sm font-medium">Couldn&apos;t load settings. Talk is using the standard board.</p>
      <button
        type="button"
        disabled={retrying}
        onClick={onRetry}
        className="min-h-[44px] rounded-xl border border-amber-300 bg-white px-3 text-sm font-semibold disabled:opacity-50"
      >
        Try again
      </button>
    </div>
  );
}
