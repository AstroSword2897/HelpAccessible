import { LAP_THEME_IDS, themeLabel, type LapThemeOverride } from "@shared/learn-and-play";
import { usePutLapThemePreference, type ThemeResolutionPayload } from "@/hooks/learn-and-play/useResolvedLapTheme";

type Props = {
  childId: number;
  resolution: ThemeResolutionPayload | null;
  disabled?: boolean;
};

const OPTIONS: Array<{ value: LapThemeOverride; label: string }> = [
  ...LAP_THEME_IDS.map((id) => ({ value: id as LapThemeOverride, label: themeLabel(id) })),
  { value: "auto", label: "Let Playtime Decide" },
];

export function ThemePreferenceToggle({ childId, resolution, disabled }: Props) {
  const put = usePutLapThemePreference(childId);
  const current = resolution?.override ?? "auto";
  const version = resolution?.version ?? 0;

  return (
    <fieldset className="space-y-2 rounded border p-3" disabled={disabled || put.isPending || !resolution}>
      <legend className="text-sm font-medium">Playtime theme</legend>
      <p className="text-xs text-slate-500">
        Theme updates apply on the next activity.
      </p>
      <div className="flex flex-wrap gap-3">
        {OPTIONS.map((opt) => (
          <label key={opt.value} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="lap-theme-override"
              value={opt.value}
              checked={current === opt.value}
              onChange={() => {
                put.mutate({ override: opt.value, version });
              }}
            />
            {opt.label}
          </label>
        ))}
      </div>
      {put.isError ? (
        <p className="text-sm text-amber-800" role="alert">
          Couldn’t save theme preference. Refresh and try again.
        </p>
      ) : null}
    </fieldset>
  );
}
