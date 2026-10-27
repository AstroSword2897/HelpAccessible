# V1-3: Talk always has Help, Break, Stop, No, More time and All done, and they do something

**Status:** built and tested. The live tablet check and the mutation checks for §2 are still to do (board row D-15).

## 1. The words are always on Talk (2026-10-10)

### The problem
V1 ships with Learn & Play off, so Talk must carry the core support words by itself. It didn't:

| Word | With Learn & Play off |
|---|---|
| Help | Only as a tile on the Simple board |
| Break | **Missing**: the header button and the quick tray belonged to Playtime |
| Stop | Only as a tile that spoke but didn't open the Stop choices |
| No | Only on whichever board was open |
| More time | **Missing** |
| All done | **Missing** |

There was a worse problem too. Stop → "Close" sent the child to `/welcome`, the **caregiver setup page**.

### What changed
- **One row on Talk:** it always shows the six words in this order: Help, Break, Stop, No, More time, All done. That
  holds whatever the Learn & Play flag or the child's Playtime setting says.
  - No new words were added (owner: "fix the existing ones; don't add new tiles"). The row uses the existing Core 40
    words (`TALK_SUPPORT_WORD_IDS`).
- **Every tap speaks** the word in the child's usual voice, exactly as a board tile does.
- **What is recorded:**
  - Help, Break, Stop and More time are recorded as **support requests** (`help_requested`, …), as the old header and
    tray did, so the behavior model sees the same thing as before;
  - No and All done are recorded as **communication** (`communication_tap` on board `core`), as a tile tap is.
- **Stop** opens the neutral "What next?" choices on Talk. "Close" now returns to Talk, never `/welcome`.
- **Unchanged:** the header Break and Stop buttons (still Playtime only), the board, the safety tile, the message bar,
  and the screen-time lock.

### Rules
- Talk is always reachable, and the support words are part of Talk, not Playtime.
- Playtime code reads none of these events.
- A support request is never scored as a failure.

## 2. The words act, and the caregiver is told (2026-10-22, owner decision)

### The problem
- **Help, Break and More time:** spoke, logged and showed a two-second message. Nothing changed for the child and
  nothing reached the caregiver.
- **Stop → "Open support":** opened an overlay holding only the word "Support" and a Close button.
- **Calm breaks:** were never recorded, so the BLM's count of calm-break requests was always 0, and the "frequent
  calm breaks" pattern could never fire.

### Owner decision
Each word still speaks, because it's the child's voice. It also acts, and it tells the caregiver.

### What changed
- **Break, and Stop → "Open support":**
  - **What opens:** a calm break view over the board, with a short calm message, the words Help, No and All done (they
    still speak and are recorded), and "Ready for more", which closes it.
  - **What is recorded:** opening it records `regulation_enter_requested`, and "Ready for more" records
    `regulation_exit_requested`.
  - **Talk keeps working:** the view keeps the core words, and closing it returns to the same board.
- **The caregiver sees requests:** Overview shows "From the tablet", the child's support requests from the last 24
  hours, newest first with the time. It reuses the tablet event list; no new endpoint, and no crisis alert. Help is a
  request, not a safety signal; the safety tile is the safety signal.
- **More time:** the caregiver sees the request. Only they can add screen time, with their PIN, as before.
- **The BLM:** no rule changed. The calm-break count now receives the events its definition always named. The Child
  Progress page shows calm breaks and support requests per week.

## How we know it works
- **§1, tests that failed before the fix and pass now** (`ChildTablet.talkSupportWords.test.tsx`,
  `talkSupportWords.test.ts`, `stopWorkflow.test.ts`):
  - all six words show on Talk with Learn & Play off, or with only the child's Playtime off;
  - each speaks, and each is recorded on the right path;
  - no Playtime request is made;
  - Stop opens the choices, and "Close" stays on Talk.
- **§1, mutation checks (6, all fail a test):**
  - the row hidden;
  - the Stop choices gated on Playtime again;
  - "Close" back to `/welcome`;
  - words not spoken;
  - the tap recorded on the wrong board;
  - No sent as a help request.
- **§1, real browser and server, both Learn & Play flags explicitly off:** the support-words, Talk and screen-time
  journeys pass.

  A first run left the flags unset. Outside production they default to on, so that run didn't count and was redone.
- **§2, tablet tests:**
  - Break speaks, opens the calm view, and records `regulation_enter_requested`;
  - "Ready for more" records `regulation_exit_requested` and closes the view;
  - "Open support" opens the same view;
  - the words inside it still speak.
- **§2, `client/src/lib/activityLogCopy.test.ts`:** requests from the last 24 hours are listed in words, newest
  first; older ones, ordinary taps and calm-break bookkeeping are left out.

**Tap pacing:** a tap made while the previous one is still being recorded is ignored, as on board tiles.
