import { LAP_THEME_IDS, themeLabel, type LapThemeId } from "@shared/learn-and-play/themeRegistry";
import { themeBackgroundPath } from "@shared/learn-and-play/assetRegistry";
import { DINO_DIG_UNLOCK_THRESHOLD, WORLD_OBJECT_CATALOG } from "@shared/learn-and-play/worldState";
import "./learn-and-play.css";

export type LocationCardState = "playable" | "locked-with-progress" | "unavailable";

export type PlaytimeUniverseMapProps = {
  locationStates: Partial<Record<LapThemeId, LocationCardState>>;
  countsByLocation: Partial<Record<LapThemeId, number>>;
  onSelectLocation: (locationId: LapThemeId) => void;
  /** AU-PLAY-05: opens the child's collections. Omitted hides the entry point. */
  onOpenCollections?: () => void;
};

function objectCountFor(locationId: LapThemeId): number {
  return WORLD_OBJECT_CATALOG.filter((o) => o.locationId === locationId).length;
}

export function PlaytimeUniverseMap({
  locationStates,
  countsByLocation,
  onSelectLocation,
  onOpenCollections,
}: PlaytimeUniverseMapProps) {
  const completedActivityCount = LAP_THEME_IDS.reduce(
    (total, locationId) => total + (countsByLocation[locationId] ?? 0),
    0,
  );

  return (
    <div
      className="lap-play-galaxy lap-play-galaxy--tablet relative h-full w-full overflow-auto rounded-3xl bg-slate-950 p-4 text-slate-50"
      data-testid="playtime-universe-map"
    >
      <h1 className="mb-2 pr-16 text-3xl font-semibold">My World</h1>
      <p className="mb-4 text-base text-slate-300">Pick a place to visit.</p>
      {onOpenCollections ? (
        <button
          type="button"
          data-testid="open-collections"
          onClick={onOpenCollections}
          className="mb-4 rounded-full border-2 border-sky-300 bg-slate-900/60 px-5 py-3 text-base font-semibold text-slate-50 hover:bg-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
        >
          My Collection
        </button>
      ) : null}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {LAP_THEME_IDS.map((locationId) => {
          const state = locationStates[locationId] ?? "unavailable";
          const count = countsByLocation[locationId] ?? 0;
          const remaining = Math.max(0, DINO_DIG_UNLOCK_THRESHOLD - completedActivityCount);
          const unlockedObjectCount = state === "playable" ? objectCountFor(locationId) : 0;
          return (
            <button
              key={locationId}
              type="button"
              data-testid={`world-location-${locationId}`}
              data-state={state}
              disabled={state !== "playable"}
              aria-disabled={state !== "playable"}
              onClick={() => {
                if (state === "playable") onSelectLocation(locationId);
              }}
              className={`relative overflow-hidden rounded-2xl border-2 p-4 text-left transition-colors ${
                state === "playable"
                  ? "border-sky-300 bg-slate-900/60 hover:bg-slate-900"
                  : "border-slate-700 bg-slate-900/30 opacity-60"
              }`}
              style={{
                backgroundImage: `url(${themeBackgroundPath(locationId)})`,
                backgroundSize: "cover",
                backgroundPosition: "center",
              }}
            >
              <div className="rounded-xl bg-slate-950/70 p-3">
                <h2 className="text-xl font-semibold">{themeLabel(locationId)}</h2>
                {state === "playable" ? (
                  <p className="text-sm text-slate-300">{unlockedObjectCount} things to discover</p>
                ) : state === "locked-with-progress" ? (
                  <p className="text-sm text-amber-300">
                    {remaining > 0 ? `${remaining} more to go` : "Almost there"}
                  </p>
                ) : (
                  <p className="text-sm text-slate-400">Not available yet</p>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
