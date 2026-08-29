import { AAC_SHADOW_MAX_SLOTS, type Core40Symbol } from "@shared/learn-and-play/play-comm";

export interface AacShadowRowProps {
  symbols: readonly Core40Symbol[];
  onSelect: (symbolId: string) => void;
  disabled?: boolean;
}

/** Deterministic AAC shadow — exactly 6 slots. Never ML-ranked. */
export function AacShadowRow({ symbols, onSelect, disabled = false }: AacShadowRowProps) {
  const slots = symbols.slice(0, AAC_SHADOW_MAX_SLOTS);
  if (slots.length === 0) return null;
  return (
    <div className="play-comm-aac-shadow" data-testid="aac-shadow-row" data-max-slots={AAC_SHADOW_MAX_SLOTS}>
      <p className="play-comm-aac-shadow__title">AAC shadow</p>
      <ul className="play-comm-aac-shadow__list" aria-label="AAC shadow">
        {slots.map((symbol) => (
          <li key={symbol.id}>
            <button
              type="button"
              className="play-comm-aac-shadow__btn"
              data-symbol-id={symbol.id}
              disabled={disabled}
              onClick={() => onSelect(symbol.id)}
            >
              {symbol.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
