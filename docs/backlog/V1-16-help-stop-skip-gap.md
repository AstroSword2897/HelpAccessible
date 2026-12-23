# V1-16: Help and Stop skip the tap gap

**Owner, 2026-12-23** (answer 5): Help and Stop skip the 2.5-second gap. The gap itself stays as V1-6 built it: the
first press goes through at once, then any other press within 2.5 s is ignored, and spamming never makes repeats.
"Do not make it too much of a change."

## Behaviour
- **The shared gap is unchanged** for every other covered button (board tiles, the other support words, pain-scale
  picks). Letters and the crisis tile stay outside it, as before.
- **Help and Stop are never held back by the shared gap.** A press of Help or Stop goes through even right after another
  button. This applies to the Talk support row, the board tiles with those ids, and the header and tray buttons.
- **Help and Stop never repeat when spammed.** Each word has its own 2.5 s repeat guard, shared across all the places
  it appears. A second Help within 2.5 s is ignored, while Stop still goes through.
- **A Help or Stop press starts the shared gap** for the other buttons, like any press. Owner's rule: after a press,
  other presses wait 2.5 s.
- **Help and Stop never look paused.** They are not `aria-disabled` or dimmed while the shared gap runs.

## Where (smallest change)
| File | Change |
|---|---|
| `client/src/pages/child/tablet/talkTapGap.ts` | `skipsTapGap(id)` for `help` and `stop`. `startNow()` starts the gap without the check |
| `client/src/pages/child/tablet/useTalkTapGap.ts` | `acceptExemptPress(word)`: that word's own repeat guard, then starts the shared gap |
| `client/src/pages/child/ChildTablet.tsx` | The board-tile, Talk support-word and header/tray handlers pick the guard with `skipsTapGap`. The header Stop button is not shown paused |
| `client/src/pages/child/tablet/TalkSupportRow.tsx`, `client/src/components/child/BoardTileGrid.tsx` | Help and Stop are not shown paused |

No server, data or event change. The events and speech for each accepted press are as before.

## Tests (red first)
In `ChildTablet.tapGapStopSpell.test.tsx`:
- Help right after a tile is spoken and logged.
- Help pressed five times within 1 s is spoken once; after 2.5 s it is spoken again.
- A tile right after Help is ignored, because Help started the gap.
- During the gap, Help and Stop are not `aria-disabled`, and No still is.
- The existing "covered buttons are aria-disabled" test uses No instead of Help.

In `talkTapGap.test.ts`:
- `skipsTapGap` is true only for help and stop.
- `startNow` starts the gap.
