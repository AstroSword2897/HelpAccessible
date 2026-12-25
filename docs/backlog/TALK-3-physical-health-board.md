# TALK-3: rename the ICU board to Physical Health; trim three Mental Health tiles

Owner decision, 2026-12-24.

## Intended behaviour

| Where | Before | After |
|---|---|---|
| Board list on Talk | "ICU" | "Physical Health" |
| Physical Health board | includes "I want a nurse" | "I want a nurse" removed; every other tile unchanged, in the same order |
| Mental Health → Who & subjects | "Not safe", "Abuse", "Trauma", "Suicide" (all four raise the child alert) | "Not safe" stays and still raises the child alert; "Abuse", "Trauma" and "Suicide" are removed |
| `POST /api/crisis/child-signal` | accepts any of the four tiles | accepts "Not safe" only; the removed tiles are refused like any tile that is not a safety tile |

Unchanged:
- The "Nurse" word on Who & subjects stays. Only the ICU board's "I want a nurse" phrase goes.
- The board id stays `icu`, so saved board choices, tile pictures and pronunciation fixes keep working. Only the title
  the child and caregiver see changes.
- The crisis banner, the alert delivery and the `child_safety_signal` alert type are unchanged. Alerts already raised
  from a removed tile still display.

## Governance

- Changes Talk vocabulary, which is a big change under the owner's rule. The owner asked for it directly
  (2026-12-24).
- No data migration: stored rows that name a removed tile id are left as they are.
- No walled file is touched.

## Responsibilities

| Unit | Responsibility |
|---|---|
| `shared/communicationBoards/phrases.ts` | The words on each board, in order |
| `shared/communicationBoards/catalog.ts` | Board ids, titles and pages |
| `shared/communicationBoards/registry.ts` | Which tile is a safety tile; the child alert route accepts only these |
| `client/src/lib/aacTileIcons.tsx` | The icon for each tile id; the removed tiles' icons go with them |
