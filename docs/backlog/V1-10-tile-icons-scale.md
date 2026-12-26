# V1-10: tile icons, pictures and labels grow with the help level and fit the screen (owner request 2026-12-22)

## Request
Asked whether icon size follows the help level, the owner answered **"yes but also make it relative to the screen
regardless of the device"**. Before this change:
- every tile icon and caregiver picture was 48 px, and every tile label the same text size, at every level;
- only the tile grew (fewer columns, taller minimum height).

## Intended behaviour
- **The size follows the tile.** Each Talk tile is a size container. Its icon (or picture) and its label are sized as
  a share of the tile's width (CSS container units, `cqi`), between a minimum and a maximum.
- **The tile follows the screen.** The grid shares the board's width between the columns, so on a phone the tiles,
  and with them the icons, are small, while on an iPad or a desktop they reach the maximum for that level.
- **More help means bigger.** Each level has its own share, minimum and maximum:

  | Level | Icon / picture: share, min, max | Label: share, min, max |
  |---|---|---|
  | 1 (least help) | 30% · 2.25rem · 3.5rem | 7% · 0.875rem · 1rem |
  | 2 | 34% · 2.5rem · 4.25rem | 7.5% · 0.9375rem · 1.125rem |
  | 3 (most help) | 40% · 3rem · 5.5rem | 8% · 1rem · 1.375rem |

  The minimums and maximums only rise from level 1 to level 3. A level never makes an icon or label smaller than
  the level below it on the same tile.
- **The symbol scales with its orb.** The line icon inside the coloured orb is half the orb's size, so it does not
  stay a small 24 px glyph in a large orb.
- **Unchanged:**
  - which tiles show (no level removes a tile);
  - columns and tile minimum heights;
  - the core words (Help, Break, Stop…);
  - the alphabet keys, which already grow with the level;
  - safety, letter and scale tiles keep their standard icons;
  - a picture still falls back to the icon if it fails to load.
- **Units:** the minimums and maximums are in rem. On the UI refresh, where the root font size grows with the window
  (16–20 px), they grow with it.

## Where the numbers live
`shared/adaptive/supportLevelUi.ts` owns the per-level presentation, so the sizes sit next to the columns and tile
heights as `tileIcon` and `tileLabel` (`{ shareCqi, minRem, maxRem }`). `BoardTileGrid` turns them into CSS
`clamp(min, share cqi, max)` values on the tile as custom properties (`--tile-icon-size`, `--tile-label-size`). The
orb, the picture, the symbol and the label read those properties.

## Browser support
Container units need Safari/iOS 16+, Chrome/Edge 105+ or Firefox 110+, which the iPad (Capacitor) and desktop targets
meet. Where they are missing, the `clamp()` declaration is ignored. The fallback size is set first: the level's
minimum.

## Tests (red first)
- **`supportLevelUi`:** each level's numbers. The minimums and maximums rise from level 1 to 3, and each minimum is
  at most its maximum.
- **`BoardTileGrid`:**
  - the tile is a size container;
  - the icon orb, the symbol, the picture and the label use the custom properties;
  - each level's tile carries its own `clamp()` values;
  - safety tiles get the same sizing as other tiles, but never a picture.

## Not behind the BLM wall
`shared/adaptive/supportLevelUi.ts` and the tablet components are outside it.

## Measured in a real browser (2026-12-22, isolated run like the owner's copy, level 2, Daily Activities)
| Screen | Tile width | Icon | Symbol | Label |
|---|---|---|---|---|
| Phone 390 × 844 | 105 px | 40 px (level minimum) | 20 px | 15 px |
| iPad landscape 1180 × 820 | 239 px | 68 px (level maximum) | 34 px | 16 px |
| Desktop 1920 × 1080 | 473 px | 74 px (maximum; the UI refresh's root font is 17.3 px here) | 37 px | 19.5 px |

Before this change the icon was 48 px and the symbol 24 px on every screen and at every level. Levels 1 and 3 use the
same mechanism with their own numbers (unit tests).
