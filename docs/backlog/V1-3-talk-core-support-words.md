# V1-3: Talk always has Help, Break, Stop, No, More time and All done, and they do something

**Status:** built and tested. The live tablet check and the mutation checks for §2 are still to do (board row D-15).
§3 is board row D-42.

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

## 3. Hard moments the child reports on the board are recorded (2026-10-28, owner)

### The problem
- **The distress tiles:** 20 tiles ("I'm sad", "I am in pain", "I am afraid", "I have chest pain", …) were stored as
  an ordinary `communication_tap`, the same as "I want juice". Their only trace was a live signal to the adaptive
  engine, which isn't kept as a record.
- **A pain-scale message:** stored the same way.
- **The result:** the Progress page's "Hard moments" counted only the caregiver's ABC entries. A child who told the
  tablet they were hurting showed "You haven't logged any hard moments".

### What changed
- **A record of its own:** tapping a distress tile, or sending a pain-scale message, also records a
  `distress_reported` tablet event with the board and tile only (no free text). The ordinary tap is still recorded,
  and the words still speak.
- **Can't be faked:** the server accepts `distress_reported` only for a registered distress tile or the pain-scale
  message, so an ordinary tile can't be reported as distress.
- **Progress:** "Hard moments" adds a line for what the child said on the tablet this week against last week, and its
  chart shows those reports as their own bars beside the caregiver's logs.
- **Overview:** "From the tablet" lists them as "Said they were upset or hurting".
- **"No pain" is not a hard moment:** on the pain scale, "No pain" is still spoken and recorded as a tap, but it
  records no `distress_reported`. The server can't check this, because the report carries no free text; the tablet
  decides.
- **Pain-scale wording fixed:** the composer added a second "pain" ("I have Severe pain pain", "I have No pain
  pain"). A severity tile is now spoken as it reads ("Severe pain", "No pain"); a place or a kind of pain is still
  "I have Head pain".
- **Progress counts today (found by the live check):** every tablet count on Progress (Talk, requests, calm breaks,
  hard moments) left out the current day. The newest week ends at the moment of the request, and its end day was
  treated as outside it. Today now belongs to this week (board row D-46).
- **Unchanged:** the BLM's rules and inputs. Whether the BLM should count these reports is a clinical decision for the
  BCBA.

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

- **§3, tests** (`validateTabletEvent.test.ts`, `ChildTablet.talkSupportWords.test.tsx`, `Progress.test.tsx`,
  `activityLogCopy.test.ts`): a distress tile and a pain message are reported, an ordinary tile and "No pain" are
  not, and the server refuses a report for a tile that isn't a distress tile. Progress shows the reports.
- **§3, mutation checks (7, all fail a test):**
  - any tile accepted as distress;
  - a pain message accepted from any board;
  - a distress tile not reported;
  - a pain message not reported;
  - "No pain" reported;
  - the old pain wording;
  - Progress reading the wrong event type.

**Tap pacing:** a tap made while the previous one is still being recorded is ignored, as on board tiles.
