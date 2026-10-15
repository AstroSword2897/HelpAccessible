# V1-3: the six core support words work on Talk with Learn & Play off

_Tier B (communication UI), with the Stop exit route checked as Tier A, because a child must never
land on a caregiver page. Branch `fix/v1-3-talk-core-words`, stacked on
`fix/v1-talk-under-screen-time-lock` (#205), since both change `ChildTablet.tsx`. Plan: ACTIVE PLAN,
Step 2. Decisions: V1 ships with Playtime and Learn off (D2), so Talk must carry these words on its
own. "Fix the existing ones; don't add new tiles" (owner, 2026-10-09)._

## 1. Problem (traced 2026-10-10 on #205 @ `930ce6b`)

| Word | Where it exists today | With Learn & Play off |
|---|---|---|
| Help | Board tile `help` (Simple board), FastSupportTray, Core 40 `help` | Only as a board tile on the Simple board |
| Break | Header button (`learner-break`), FastSupportTray, Core 40 `break` | **Missing**: the header button is gated on `playtimeUiEnabled` (`ChildTablet.tsx`, AU-PLAY-01) and the tray lives in the Playtime shell |
| Stop | Header button (`learner-stop`), board tile `stop`, Core 40 `stop` | Only as a board tile, which speaks but doesn't open the neutral Stop options |
| No | Board tiles `no` / `no-daily`, Core 40 `no` | Only on whichever board is open |
| More time | FastSupportTray, Core 40 `more_time` | **Missing** |
| All done | Core 40 `all_done` (Core40Drawer, Playtime only) | **Missing** |

Also:
- `NeutralStopOptions` renders only when `playtimeUiEnabled`.
- Its "Close" choice (`close_app`) navigates to `/welcome`, which is the **caregiver onboarding
  page** (`client/src/App.tsx`). A child who taps Stop then Close leaves Talk for a caregiver
  screen.

## 2. Intended behaviour

- **Talk support row.** Talk always shows one row with the six words, in this order: Help, Break,
  Stop, No, More time, All done.
  - It's rendered by `TalkSupportRow` inside the Talk panel, whatever the Learn & Play flag or the
    per-child Playtime setting says. No new words: the row is a fixed subset of the existing Core 40
    catalog (`TALK_SUPPORT_WORD_IDS`), and the labels come from that catalog.
- **Every tap** speaks the word's label through the existing `speakPhrase` path (same voice, sound
  preference and `playVoice` permission as a board tile). It never calls `/api/play-comm`.
- **Help, Break, Stop and More time** also go through the existing
  `onLearnerSupport(action, "talk")`: the same tablet event, session log, adaptive event and
  announcement as the header and tray today. They are support requests, not communication taps,
  so the behaviour model sees exactly what it saw before.
- **No and All done** are communication: a `communication_tap` on board `core` with the Core 40 id
  and label (accepted by `validateTabletEventPayload`), plus a session log. This is the same thing a
  board tile tap does.
- **Stop** opens the neutral Stop options on Talk too, whatever the flag. They no longer depend on
  `playtimeUiEnabled`.
- **"Close"** after Stop returns to Talk (`/child?mode=talk`) in a resting state. It never goes to
  `/welcome`.
- **Unchanged:**
  - the header Break/Stop buttons stay a Playtime surface (gated as before);
  - the board, the crisis safety tile, the message bar;
  - the screen-time lock behaviour from V1-1.

## 3. Governance

- `.claude/review-rules.md` rule 1 (Talk always reachable): the core support words are part of
  Talk, not of Playtime.
- **Rule 2 (Playtime behaviour-blind):** untouched. No Playtime code reads the new events. The row
  imports only static Core 40 data from `shared/learn-and-play/play-comm`, not any Learn & Play
  runtime or flag.
- **Support requests are not scored as failure:** Help, Break, Stop and More time keep their
  learner-support event types, with no new adaptive signals.
- **Resolves DR-12:** Playtime gating covers Playtime surfaces only. Talk's support words aren't a
  Playtime surface.

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `shared/communicationBoards/talkSupportWords.ts` (new) | `TALK_SUPPORT_WORD_IDS`, and `talkSupportWords()`: the six Core 40 symbols in order, each with its learner-support action where one exists |
| `client/src/pages/child/tablet/TalkSupportRow.tsx` (new) | Renders the six buttons; reports the chosen word; no side effects of its own |
| `client/src/pages/child/tablet/TalkModePanel.tsx` | Renders the row above the board |
| `client/src/pages/child/ChildTablet.tsx` | `onTalkSupportWord`: speak, then log through the support or communication path; neutral Stop options on Talk |
| `client/src/lib/learn-and-play/play-comm/stopWorkflow.ts` | `close_app` returns to Talk |

## 5. Tests (red first where behaviour changes)

- **Shared:** the six ids exist in Core 40, in order, with the right support actions.
- **ChildTablet with the Learn & Play flag off, and with per-child Playtime off:**
  - all six words are visible on Talk;
  - each speaks its label;
  - Help, Break, Stop and More time post their learner-support event;
  - No and All done post a `communication_tap` on `core`;
  - no `/api/play-comm` request is made.
- **Stop from Talk with the flag off:** shows the neutral options. "Close" stays on `/child` (Talk),
  never `/welcome`.
- **Flag on:** the header Break/Stop still work (existing tests unchanged).
- **`stopWorkflow`:** `close_app` resolves to `/child?mode=talk`.
- **Synthetics:** a Talk journey taps a support word and waits for the session log, with Learn &
  Play off.

## 6. Evidence (2026-10-10)

**Status:** Confirmed defect, fixed.

**Red before the fix** (`ChildTablet.talkSupportWords.test.tsx`, `talkSupportWords.test.ts`,
`stopWorkflow.test.ts`):
- with Learn & Play off there was no "Say it fast" row (all five tablet cases failed);
- `close_app` resolved to `/welcome`.

**Green after:**
- all six words show on Talk in order, each speaks its label, and they're logged on the intended
  paths: `help_requested`, `break_requested` and `more_time_requested` with source `talk`; No and
  All done as `communication_tap` on `core`;
- no `/api/play-comm` request;
- Stop opens the neutral options, and Close stays on `/child`;
- the row is also shown when only the child's Playtime setting is off.

**Tap pacing:** taps made while the previous tap is still being logged are ignored, because the row
is disabled while the tablet is busy (the same `isBusy` rule as board tiles). The test taps one
word at a time, as a child does.

**Mutation checks** (isolated worktree, clean tree before and after at `61ee382`; each file
restored with `git checkout --`). All 6 killed:

| # | Mutation | Killed by |
|---|---|---|
| N1 | Row not rendered | 5 tests |
| N2 | Neutral Stop options gated on `playtimeUiEnabled` again | Stop test |
| N3 | Close back to `/welcome` | 2 tests |
| N4 | Support words not spoken | speech test |
| N5 | Core tap logged on the active board instead of `core` | logging test |
| N6 | No / All done sent as a help request | 2 tests |

**Synthetics against a real server and browser, Learn & Play off**:
- **Correction (2026-10-10):** a first run left `ENABLE_LEARN_AND_PLAY` and
  `VITE_ENABLE_LEARN_AND_PLAY` unset. Outside production both default to **on**
  (`server/learnAndPlayEnabled.ts`, `featureFlag.ts`), so that run had Learn & Play **on**. It's
  not evidence for the flag-off case. (The unit tests above do mock the flag off.)
- **Rerun with both flags explicitly `0`** (throwaway server on :3110, database dropped after, local
  merge with SYN-1 #197 for the console-error rules): `caregiver.tablet_talk_support_words`,
  `caregiver.tablet_talk` and `caregiver.screen_time` 3/3 passed.
- **Full catalog** on an integration tree (V1-1, V1-3, VERIFY-6, V1-4, V1-5, DASH-1, SYN-1), both
  flags `0`: 24/27 passed. The 3 failures are the Learn & Play journeys (`learn_and_play`,
  `play_comm`, `tablet_playtime`), which can't pass with it off. With both flags on, 27/27.
- **Without #197**, Talk journeys fail the console-error rule on 401s before sign-in and 403s on
  `/api/voice-analytics/event`. That's pre-existing; #197 is the harness fix, and VERIFY-6 removes
  the consent 403s.

**Runs:**
- `tsc`: clean.
- Local CI mirror (`ci.yml`): 23/23 at `61ee382` (4540 unit tests with Postgres).
- Extra jobs: 10/10, with Semgrep 0 findings.
