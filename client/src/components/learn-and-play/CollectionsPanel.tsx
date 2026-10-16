import { computeCollections } from "@shared/learn-and-play/worldProgression";
import { themeLabel, type LapThemeId } from "@shared/learn-and-play/themeRegistry";
import "./learn-and-play.css";

type Props = {
  earnedItemIds: string[];
  /** Only places the child can actually visit are shown. */
  playableLocationIds: LapThemeId[];
  onClose: () => void;
};

/**
 * What the child has found and built, grouped by where it lives.
 *
 * Deliberately not a score: there is no percentage, no total, no "x of y" framing and nothing to
 * chase. Items not yet found are shown as quiet placeholders so a collection reads as a place
 * with room in it rather than a target the child is behind on.
 */
export function CollectionsPanel({ earnedItemIds, playableLocationIds, onClose }: Props) {
  const collections = computeCollections(earnedItemIds).filter((collection) =>
    playableLocationIds.includes(collection.locationId),
  );

  return (
    <div
      className="lap-play-galaxy lap-play-galaxy--tablet relative h-full w-full overflow-auto rounded-3xl bg-slate-950 p-4 text-slate-50"
      data-testid="collections-panel"
    >
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">My Collection</h1>
          <p className="mt-1 text-base text-slate-300">Everything you have found so far.</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          data-testid="collections-close"
          style={{ minWidth: 64, minHeight: 64 }}
          className="rounded-full border-2 border-sky-200 bg-slate-900/70 px-4 py-3 text-base font-semibold text-slate-50 hover:bg-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
        >
          Back
        </button>
      </div>

      {collections.length === 0 ? (
        <p className="text-base text-slate-300" data-testid="collections-empty">
          Visit a place to start your collection.
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        {collections.map((collection) => (
          <section
            key={collection.id}
            data-testid={`collection-${collection.id}`}
            aria-labelledby={`collection-heading-${collection.id}`}
            className="rounded-2xl border-2 border-slate-700 bg-slate-900/50 p-4"
          >
            <h2 id={`collection-heading-${collection.id}`} className="text-xl font-semibold">
              {collection.label}
            </h2>
            <p className="mb-3 text-sm text-slate-400">{themeLabel(collection.locationId)}</p>
            <ul className="grid grid-cols-1 gap-2">
              {collection.items.map((item) => (
                <li
                  key={item.id}
                  data-testid={`collection-item-${item.id}`}
                  data-earned={item.earned ? "true" : "false"}
                  className={`rounded-xl border px-3 py-2 text-base ${
                    item.earned
                      ? "border-sky-300 bg-slate-800/80 text-slate-50"
                      : "border-dashed border-slate-700 bg-slate-900/40 text-slate-500"
                  }`}
                >
                  {item.earned ? (
                    item.label
                  ) : (
                    <span>
                      <span aria-hidden="true">• • •</span>
                      <span className="sr-only">Not found yet</span>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
