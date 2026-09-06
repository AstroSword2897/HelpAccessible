import { AAC_SHADOW_MAX_SLOTS, type Core40Symbol } from "@shared/learn-and-play/play-comm";

export interface AacShadowRowProps {
  symbols: readonly Core40Symbol[];
  onSelect: (symbolId: string) => void;
  disabled?: boolean;
}

/**
 * Six quick-word chips — Quiet Palette, diegetic over illustrated layers.
 * Same deterministic slots as rankAacShadowSlots; never ML-ranked.
 */
export function AacShadowRow({ symbols, onSelect, disabled = false }: AacShadowRowProps) {
  const slots = symbols.slice(0, AAC_SHADOW_MAX_SLOTS);
  if (slots.length === 0) return null;
  return (
    <div className="play-comm-aac-shadow" data-testid="aac-shadow-row" data-max-slots={AAC_SHADOW_MAX_SLOTS}>
      <ul className="play-comm-aac-shadow__list" aria-label="Quick words">
        {slots.map((symbol) => (
          <li key={symbol.id}>
            <button
              type="button"
              className="play-comm-aac-shadow__btn"
              data-symbol-id={symbol.id}
              disabled={disabled}
              onClick={() => onSelect(symbol.id)}
            >
              <span className="play-comm-aac-shadow__glyph" aria-hidden>
                {symbol.label.slice(0, 1)}
              </span>
              <span className="play-comm-aac-shadow__label">{symbol.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
