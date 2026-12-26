# V1-8: iPad tiles in Daily Activities (owner request 2026-12-21)

## Request
"on default icons add ipad as well". Asked which form, the owner chose **"An 'iPad' tile"**: tiles such as "I want my
iPad" and "Can I have the iPad?" in Daily Activities, with a tablet icon, next to the TV tiles.

## Intended behaviour
- **Two new tiles in Daily Activities**, straight after "Turn off the TV please":

  | tileId | Label (spoken as written) | Icon (Lucide) |
  |---|---|---|
  | `ipad-want` | I want my iPad | `Tablet` |
  | `ipad-ask` | Can I have the iPad? | `TabletSmartphone` |

- **The board is generated from its phrase list** (`symbolBoard`, layout "tiles"), so the tiles after them move one
  or two places. Nothing stores tile positions; settings, logs and fixes refer to tiles by tileId.
- **Speech.** "iPad" is not an acronym under the pronunciation rules (2–6 capital letters, or the known list), and
  the word is shorter than the 7-letter review cut-off. It is spoken as written, by both the cloned voice and the
  device voice. A caregiver can still add a pronunciation fix if a voice says it badly.
- **Icons.** Every catalog tile must have an icon, and no icon may repeat on a page (`aacTileIcons.test.ts`). Both
  new icons are unused anywhere else.

## Governance
- Content only: no new data, routes or storage.
- No adaptive change: the tiles have no `adaptiveSignal`, so they count as ordinary Talk taps.
- No clinical or safety meaning: they are not crisis, pain or safety tiles.

## Responsibilities
| Unit | Change |
|---|---|
| `shared/communicationBoards/phrases.ts` | Two phrases in `DAILY_ACTIVITIES_PHRASES` after `tv-off` |
| `client/src/lib/aacTileIcons.tsx` | `ipad-want` → `Tablet`, `ipad-ask` → `TabletSmartphone` |

## Tests (first)
- **The catalog has both tiles** on Daily Activities, with the exact labels and speech, directly after `tv-off`.
- **Each tile has its own icon.** The existing coverage test and the no-repeat-per-page test both pass.
- **Speech is unchanged:** `prepareSpeakableText` leaves both phrases as written.
