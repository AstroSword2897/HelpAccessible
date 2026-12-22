# V1-6: Talk tap gap, Stop choices that act, spelled words spoken as words, Space key

Status: implementing on `fix/talk-tap-gap-stop-spell` (from `origin/main` 513ba8b9). Owner requests and decisions,
2026-12-21.

## 1. What was found (live check on an isolated instance, :3105, throwaway data)

| Item | What happened |
|---|---|
| Break (Talk row and header) | Opens the calm break view and records the request. Works |
| Stop (Talk row and header) | Opens "What next?". Works |
| Stop → "Open support" | Opens the calm break view. Works |
| Stop → "Stay quietly", "Go home", "Close" | Each closes the box and **does nothing else**. They set `interactionState` to `"resting"`, but nothing reads that value. On Talk, "Go home" and "Close" navigate to `/child?mode=talk`, which is the page the child is already on |
| Header Break / Stop | Act, but **don't speak**. The Talk-row words do speak (V1-3: "every tap speaks") |
| Alphabet: spell C-A-T, then Speak | The request is `"CAT"`, and `prepareSpeakableText` answers `"C A T"`. Any all-caps word of 2-6 letters is read as an acronym, letter by letter (`shared/pronunciation/prepareSpeakableText.ts:91`). Letters are added to the message in capitals, so every spelled word of 2-6 letters is spoken letter by letter |
| Alphabet: no Space key | Words run together ("IWANTWATER") |
| Tap pacing | Only the same button is paced (500 ms). Nothing paces different buttons |

## 2. Owner decisions (2026-12-21)

1. **Tap gap:** "Board + support". There is one shared **2.5-second** gap across board tiles and the Talk support
   words (Help, Break, Stop, No, More time, All done). Letters, Space, Clear and Speak are **not** covered, so spelling
   stays usable.
2. **Stop choices:** "Give each a job":
   - **Stay quietly:** a silent, still resting screen. It keeps Help, No and All done, plus "I'm ready".
   - **Go home:** back to the child's home board, with the message cleared.
   - **Close:** renamed **"Keep going"**. It just closes the box.
3. **Where:** a new PR from `main`. The Space key also goes onto the local `feat/ui-refresh-responsive` branch,
   whose message bar is the one used on :3000.

## 3. Intended behaviour

### 3.1 Tap gap
- After an accepted press of any covered button, presses on covered buttons are ignored for **2,500 ms**
  (`TALK_TAP_GAP_MS`). The covered buttons are:
  - board tiles;
  - the six support words, in the Talk row, in the calm view and on the quiet screen;
  - the header and tray support buttons, which do the same jobs.
- **Pain-scale picks** are covered too: each pick speaks at once, so it is a board button.
- **Never covered:**
  - the **safety (crisis) tile**: D3, the Crisis Engine, is unchanged, and an alert must never wait;
  - letters, Space, Clear and Speak;
  - "Ready for more", "I'm ready" and the Stop choices, which are controls that close a view;
  - the caregiver PIN keypad.
- An ignored press does nothing: no speech, no event and no log. The child is not told off or shown an error.
- **While the gap runs, the covered buttons look paused.** They dim, and `aria-disabled` is set on them, so a child
  can see the press was taken and a screen reader says the button isn't available yet. They return on their own
  after 2.5 s.
- The existing 500 ms same-button guard on letters stays, so a double letter typed very fast is still stopped.

### 3.2 Stop choices
- **"Stay quietly"** opens the quiet screen over the board.
  - No sound and no movement of its own. The title is "Quiet time."
  - It keeps Help, No and All done, which still speak in the child's voice, because Talk is never blocked (V1-3), and
    "I'm ready", which closes it.
  - **No new event type.** Stop has already recorded `stop_requested`, and the BLM's counts are unchanged.
- **"Go home"** selects the child's home board, which is the board set in the profile, or else the first enabled
  board. It shows page 1 and clears the message. In Playtime it still returns to Talk, as before.
- **"Keep going"** (formerly "Close") closes the box and changes nothing else. Its value stays `close_app`, so
  stored events and Playtime keep working.
  - In Playtime, "Close" used to send the child back to Talk. "Keep going" now leaves them in the activity, as the
    label says. "Go home" is the choice that returns to Talk.
- "Open support" is unchanged: it opens the calm break view.

### 3.3 Header Break / Stop speak
- When a header or tray button maps to a support word, it speaks the word, exactly as the Talk row does.

### 3.4 Spelling
- Letters go into the message in **lower case**, so a spelled word is spoken as a word: "cat", not "C A T".
- Words in `KNOWN_ACRONYMS` (for example "icu", "adhd") are still said letter by letter, even when spelled in lower case. "tv" is not in that list, so a spelled "tv" is read as a word; the board's "TV" tiles are in capitals and are still said "T V".
- A **Space** button sits next to Clear and Speak whenever the message bar is shown.
  - It adds a single space after the last word.
  - It never adds a leading space or two spaces in a row.

## 4. Rules kept
- Talk stays reachable. The gap delays only the next covered press, and never speech that is already under way.
- The crisis path is untouched, and its tile is never delayed.
- No BLM input changes and no new tablet event types. BLM-walled files are not touched.
- `close_app` keeps its value. Only its label changes.

## 5. Responsibilities

| Piece | Responsibility |
|---|---|
| `client/src/pages/child/tablet/talkTapGap.ts` | `TALK_TAP_GAP_MS` and `createTalkTapGap(now)`, a pure gate: `tryPress()` returns true and starts the gap, or false while the gap runs; `remainingMs()` |
| `ChildTablet.tsx` | Runs board tiles (not letters, not the crisis tile) and support words through the gate. Keeps a `tapGapActive` flag for the dimming, with a timer. Adds the quiet screen and the home-board choice. Header and tray support speak |
| `TalkSupportRow.tsx`, `TalkModePanel.tsx` / board grid | Show the paused look (`aria-disabled`, dimmed) while the gap runs |
| `NeutralStopOptions.tsx` | Label "Keep going" for `close_app` |
| `MessageBar.tsx` | Optional `onSpace`: shows a Space button |
| `stopWorkflow.ts` | `stay_quietly` says that it opens the quiet screen |

## 6. Tests (written first)
- **`talkTapGap`:**
  - the first press is accepted;
  - a press 2,499 ms later is refused, and one at 2,500 ms is accepted;
  - a refused press doesn't restart the gap.
- **ChildTablet:**
  - two different tiles 1 s apart: the second doesn't speak or record;
  - after 2.5 s it does;
  - a tile, then a support word within 2.5 s: the word is ignored;
  - the crisis tile right after a tile still sends the alert and speaks;
  - letters typed quickly all land in the message, and so does a tile pressed right after them;
  - the covered buttons are `aria-disabled` during the gap and enabled after it.
- **Stop:**
  - "Stay quietly" opens the quiet screen, whose Help/No/All done speak, and "I'm ready" closes it;
  - "Go home" from another board selects the home board and clears the message;
  - "Keep going" closes the box and stays on the same board.
- **Header:** header Break speaks "Break".
- **Spelling:**
  - C, A, T, then Speak speaks "cat";
  - Space gives "cat dog";
  - a leading or doubled Space is ignored.
- **Mutation checks:**
  - gap 2,500 → 0;
  - the crisis tile under the gap;
  - letters under the gap;
  - drop the lower-casing;
  - Space adds doubles;
  - "Go home" does nothing;
  - "Stay quietly" does nothing.

## 7. Results (2026-12-21, L1 local)

**What changed against §3, and why:**
- Pain-scale picks were added to the gap (§3.1), because each pick speaks straight away, like a tile.
- **Adaptive grouping.** Talk taps are grouped into one adaptive event per 3 s (READY-1 §4.1). With a 2.5 s gap, a
  group now holds at most two taps. The grouping test was changed to two taps, and still proves grouping and order.

**Existing tests updated for the new behaviour:**
- Talk support words, Talk-never-waits and adaptive grouping now space their presses 2.5 s apart. They move the
  clock rather than turning the gap off.
- "Close" became "Keep going" in the Stop tests and in the `use_talk_support_words` synthetic journey. Playwright
  waits on `aria-disabled`, so the journey waits out the gap on its own.

**Checks:**
- **Red, then green.** 12 new tablet tests, 4 for the gap rule, 3 for spelling, plus the Stop-rule tests. All failed
  first for the intended reason (the crisis one passed, as expected), then passed.
- **Full suite.** `vitest run`: 489 files, 6253 passed, 16 skipped, 0 failed.
- **Static checks.** `tsc` 0; `lint:changed` OK (21 files); `check:banned-copy` OK; `check:migration-numbers` OK;
  `npm run build` OK; `release:manifest -- --expect release/v1.0.features.json` matches (clean production env).
- **Mutation checks.** 19 mutants, 19 killed (`~/HelpAccessible-local-ci/talkgap/mutate.sh`, outside the repo):
  - gap set to 0;
  - a refused press restarting the gap;
  - the gap boundary moved;
  - the crisis tile put under the gap;
  - the crisis tile shown paused;
  - letters put under the gap;
  - support words or pain picks not gated;
  - header support silent;
  - tiles or support words not shown paused;
  - capitals kept;
  - Space doubling or leading;
  - no Space key;
  - Stay quietly or Go home doing nothing;
  - "Keep going" relabelled "Close", navigating away, or opening the quiet screen.

  The first run found a weak crisis test: its first tap was itself a crisis tile. The test now taps an ordinary tile
  first and checks the alert names `not-safe`.
- **Not run.** Hosted CI (blocked by billing) and the synthetic journeys in a browser. Those are L2/L3.
