import { CORE40_CATALOG, type Core40Symbol } from "@shared/learn-and-play/play-comm";

export interface Core40DrawerProps {
  onSelectSymbol: (symbolId: string) => void;
  /** When Quiet Mode symbolSetSize is top12, pass true to show highest-priority 12 only. */
  top12Only?: boolean;
  /** Optional highlight for symbols already in the draft. */
  selectedSymbolIds?: readonly string[];
  disabled?: boolean;
}

function visibleCatalog(top12Only: boolean): readonly Core40Symbol[] {
  if (!top12Only) return CORE40_CATALOG;
  return [...CORE40_CATALOG].sort((a, b) => a.corePriority - b.corePriority).slice(0, 12);
}

/**
 * Core 40 vocabulary drawer — static catalog + priority order.
 * Typed/AAC only; modalities stay available (no Quiet Mode modality lockout).
 */
export function Core40Drawer({
  onSelectSymbol,
  top12Only = false,
  selectedSymbolIds = [],
  disabled = false,
}: Core40DrawerProps) {
  const symbols = visibleCatalog(top12Only);
  const selected = new Set(selectedSymbolIds);

  return (
    <div className="play-comm-core40" data-testid="core40-drawer">
      <p className="play-comm-core40__title">Core 40</p>
      <ul className="play-comm-core40__list" aria-label="Core 40 symbols">
        {symbols.map((symbol) => {
          const isSelected = selected.has(symbol.id);
          return (
            <li key={symbol.id}>
              <button
                type="button"
                className={
                  isSelected
                    ? "play-comm-core40__btn play-comm-core40__btn--in-draft"
                    : "play-comm-core40__btn"
                }
                disabled={disabled}
                aria-label={symbol.label}
                data-symbol-id={symbol.id}
                data-core-priority={symbol.corePriority}
                onClick={() => onSelectSymbol(symbol.id)}
              >
                {symbol.label}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
