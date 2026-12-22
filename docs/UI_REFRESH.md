# UI refresh: intensity tiers, tokens and primitives (Phases 0–1)

**Status:** Phases 0–1 in progress. Owner decisions on 2026-12-13:
- scope this round is Phases 0–1;
- the tier comes from existing settings, so there is no schema change.

**Flag:** `uiRefresh`. It is on by default in development and off in V1.0 (`release/v1.0.features.json`).

## Goal
AuXel should feel warm and tactile without adding surprise. For autistic children, the same thing happening the
same way every time is part of what makes an app feel fun. That fun comes from predictability, touch and a
familiar look, not from noise, speed or streaks.

One intensity tier decides how lively a screen is. Motion and sound read from it; colour comes from the app's original theme (calm or standard).

## Tiers
| Tier | When | Motion | Sound |
|---|---|---|---|
| Calm | Any of the four signals in "Mapping" below | None; state changes are instant colour swaps | Off |
| Standard (default) | Otherwise | Press compresses (80 ms down, 120 ms up); feedback 80–250 ms | Off by default |
| Lively | Playtime `sensoryIntensity` is `high` and nothing forces Calm | Standard plus a success reveal and particles (at most 24, burst only) | Caregiver may turn on chimes (later phase) |

### Mapping
The tier comes from settings that already exist, and **the most restrictive signal wins**
(`client/src/lib/motion/tier.ts`, `resolveMotionTier`).

**Calm** if any of these is true:
- the OS or browser asks for reduced motion;
- Quiet Mode is on (Playtime callers pass it in);
- the child profile's theme is `calm`;
- Playtime `sensoryIntensity` is `calm`.

**Lively** only if Playtime `sensoryIntensity` is `high` and nothing above forces Calm.

**Standard** otherwise, including when the Playtime settings are unavailable (Playtime is off in V1).

**Why this source:**
- `sensoryIntensity` is stored on `playtime_settings` (`shared/schema.ts:405`), and caregivers edit it only in
  `PlaytimeSettingsCard`.
- Quiet Mode exists only inside Playtime (`useQuietModeController`).
- The only app-wide setting is the profile theme (`calm` | `playful`, applied by `ThemeSync` in `App.tsx`).

A single app-wide intensity field would be cleaner, but needs a migration and an API change. Deferred.

## Guardrails (every refresh change)
| # | Rule | Source |
|---|---|---|
| 1 | Talk is always reachable and never waits. No animation, splash, mascot or transition sits between a tap and speech. `communicationAlwaysAvailable` stays `true`. | review-rules hard rule 1; `wouldHideTalk` in `shared/instructional-safety/evaluate.ts` |
| 2 | Word positions never move on Talk. No shuffling, staggered entry or layout animation on boards. | AAC motor planning; Phase 3 adds a grid-stability test |
| 3 | Playtime stays behavior-blind. No reads or writes of behavior data, and no imports of behavior engines. | review-rules hard rule 2 |
| 4 | No engagement measurement (`engagementScore`, `emotionEstimate` and the other banned fields). | review-rules hard rule 5 |
| 5 | No banned copy (stress, overwhelmed, dysregulated, anxiety, meltdown, noncompliance, motivation). | review-rules hard rule 6; `npm run check:banned-copy` |
| 6 | No flashing. Ambient easing at least 400 ms. Particles burst only, at most 24 (`MAX_PARTICLES`), and none under reduced motion or Quiet Mode. | `docs/PLAYTIME_ART_DIRECTION.md:16`; `gameFeel/particles.ts:1` |
| 7 | Tablet targets at least 64px. Colour is never the only signal. Screens still work with decorative layers hidden. | Accessibility baseline |
| 8 | Use `themeLabel()`. Never store `themeId: "default"`. | review-rules hard rule 8 |
| 9 | No child-facing theme or character picker until legal sign-off. Caregivers choose. | review-rules hard rule 9 |
| 10 | Quiet Mode never emits `SENSORY_OVERLOAD_DETECTED`. | review-rules hard rule 10 |
| 11 | Honest copy: no unbacked stats or clinical claims. | `docs/CAREGIVER_WORDING.md` |

## Motion limits (`client/src/lib/motion/`)
- **Never blocks input or speech.** Handlers run synchronously on activation, and animation is cosmetic.
- **Interruptible.** A new press replaces the running animation; nothing queues.
- **No overshoot.** Springs are critically damped (stiffness 420 needs damping of at least 41 at mass 1; the
  plan's 34 would still overshoot slightly) and entries ease out. The
  existing Playtime `gameFeelTransition` (damping 28) is left unchanged this round.
- **Short.** Feedback is 80–250 ms and rewards at most 700 ms. Nothing loops.
- **Small.** At most 8px of travel for feedback and 12px for content entering. Nothing rotates, zooms or flashes.
- **At most two things move at once on a screen.**

## Tokens (`client/src/styles/tokens.css`)
- **Area colours:** the app's original theme colours, not new hues: `--area-talk` is `--primary` (blue),
  `--area-play` is `--secondary` (green), and `--area-care` and `--area-guidance` are `--accent` (yellow). The calm
  theme recolours them through its own palette; the refresh adds no colour overrides.
- **Press depth:** `--press-depth` is 4px in Standard and Lively, and 0 in Calm.
- **Radii:** `--radius-card` (1.5rem), `--radius-hero` (2.5rem).
- **Type scale:** display 56/40/28, body 18/16.
- **Tier classes:** `tier-calm`, `tier-standard` and `tier-lively` go on `<html>`. `MotionTierRoot` (beside `ThemeSync` in
  `App.tsx`) sets them **only when `uiRefresh` is on**, so rendering with the flag off is unchanged.

## Primitives (Phase 1)
None of these is used by a page yet; Phases 2–4 adopt them.
- **`Button`:** a `pressable` variant with a solid bottom edge from `--press-depth`, which is colour-only in Calm,
  and a `tablet` size with a 64px minimum.
- **`TalkTile`:** press state only. It calls its handler on activation with no added delay, and has no layout
  motion.
- **`SectionHeader`:** icon, title and one line.
- **`EmptyState`:** the existing logo, one sentence and one action.
- **`ProgressSteps`:** step n of m, announced to screen readers.
- **`Mascot`:** kept in the repo with its tests (owner decision 2026-12-14), but not shown on any page; the existing
  logo is used in its place.

## Corrections to the redesign plan (checked against `main` at `8a379adf`)
| Plan says | Code says | Effect |
|---|---|---|
| The app "already stores sensoryIntensity" as the app-wide setting | It's Playtime-only (`playtime_settings`), and so is Quiet Mode | The tier mapping above |
| "Tier B PRs into dev" | `origin/dev` is 667 commits behind `main`, and the owner's rule is PRs into `main` | Refresh PRs target `main`, behind `uiRefresh` |
| Star fly-in is "600 ms (the existing starFlyIn.ts)" | `runStarFlyIn` is a no-op placeholder (`starFlyIn.ts:5-10`) | The star flight is new work (Phase 6) |
| `choiceVariants` springs are critically damped | `gameFeelTransition` is stiffness 420, damping 28 (slight overshoot); `failure` is a 0.35 s shake (`gameFeel/motion.ts:3-19`) | Replace in Phase 6; new primitives use damping 34 or more |
| Dashboard shows "ADAPTIVE DEFAULT" | The "Adaptive Landscape" card shows the raw `uiContract.landscape` value (`Overview.tsx:393`); "Novel settings" is in `guidance/ObservedPart.tsx:47` | Rename in Phase 4 |
| Talk latency synthetic and screenshot goldens | Neither exists; `test/synthetics/e2e/` has `catalog.spec.ts` only | Phase 3 adds the latency baseline first |
| Speech fires on pointer-up | Tiles speak on `onClick` (`BoardTileGrid.tsx:132,177`), which fires after release | Keep `onClick`; press visuals must not wrap or delay it |
| Weekly recap "Sam used Talk on 4 days" | Counting a child's Talk days is usage measurement, so it needs a wording and privacy check against `CAREGIVER_WORDING.md` and the banned-field rule | Owner decision before Phase 4 |

Confirmed as accurate:
- `MAX_PARTICLES = 24`;
- the Playtime parts (GalaxyMap, QuestCard, StarJarWidget, RankBadge, LevelUpModal, RewardToast);
- `reducedChoiceVariants`, `usePrefersReducedMotion` and `themeLabel`;
- the pages and components the plan names.

## Phases
| Phase | Delivers | Status |
|---|---|---|
| 0 | This doc and the `uiRefresh` flag | This branch |
| 1 | Tokens, tier classes, `useMotionTier`, motion limits, primitives and tier-matrix tests | This branch |
| 2 | Front door: Home hero, AuthShell, 3-section `/welcome` with a caregiver look picker | `feat/ui-refresh-front-door` |
| 3 | Talk tactility: tier-aware press on board tiles and letter keys, message-bar chip. Category colours and haptics deferred (see Phase 3). | `feat/ui-refresh-talk` |
| 4 | Assessment cards; dashboard checklist, labels and empty states | Later |
| 5 | Device QA, VoiceOver, household beta, flag on | Later |
| 6 | Playtime worlds (after V1) | Separate track |

## Phase 2: front door (Home, AuthShell, `/welcome`)
Everything here renders only with `uiRefresh` on. With it off, each page renders exactly as before. The existing
logic is reused unchanged (auth, the dashboard PIN gate, setup saving), and every link, button and field keeps its
name, so tests and synthetics are unaffected.

- **Home:**
  - a full-width hero over the polka dot artwork, with the headline "Every child has
    something to say", the existing description, a pressable "Get started" (or "Continue setup" when signed in) and
    the existing logo beside the Talk demo;
  - a framed tablet showing a Talk board, with a **one-pass** 3-tap demo in Standard and Lively, and still in Calm.
    It plays once rather than looping, so nothing on the page loops;
  - three `SectionHeader` areas: Talk, Playtime (marked "Coming later" while Playtime is off) and Care guidance;
  - the trust strip;
  - the short medical notice (`MEDICAL_NOTICE_SHORT`), **kept visible**. The plan suggested moving it into a FAQ
    accordion; hiding a safety notice behind a click weakens it, so it stays on the page.
- **Background:** the polka dot artwork stays (owner decision 2026-12-14). Pages sit on `PolkaBackground` exactly
  as before; the refreshed Home has no background of its own, and its area cards use the original `card-polka` style.
- **AuthShell:** unchanged by the flag. It already shows the existing logo and the original colours.
- **`/welcome`:**
  - one page in three numbered sections: 1. Names, 2. Choose a look, 3. Confirm and open. A `ProgressSteps` bar
    follows the progress.
  - It stays one page, not a wizard, so every field remains visible and the synthetic onboarding journey still
    works.
  - "Choose a look" is a caregiver choice between **Calm** (still; presses change colour only) and **Standard**
    (gentle press movement). It saves the existing profile `theme` (`calm` or `playful`) through the same setup save.
    There's no API change, and nothing is asked of the child (guardrail 9).
  - Lively isn't offered here. It is Playtime's `sensoryIntensity` and is chosen in Playtime settings, so onboarding
    needs no Playtime API.

## Phase 3: Talk tactility (`BoardTileGrid`, `MessageBar`)
Talk is the child's voice, so this phase changes **how a press looks and nothing else**. With `uiRefresh` off, both
components render exactly as before.

- **Symbol tiles:**
  - With the flag on, the tile press uses `.ui-pressable` instead of today's `tablet-button-press` scale (0.97).
  - In Standard and Lively, the face sinks into a solid bottom edge (80 ms down, 120 ms back). In Calm and under
    reduced motion nothing moves; the press shows as a border and a darker fill.
  - Safety tiles keep their red border and get a red press edge.
  - The icon orb's 1px press nudge is also switched off in Calm.
- **Letter keys:** keep their key look. With the flag on they drop the scale class, and in Calm their press nudge is
  switched off.
- **Message bar:** the message sits in a chip in the Talk colour, and Clear and Speak become tablet-size (at least
  64px). The live region, its text and the button names are unchanged.
- **Must not change** (each has a test):
  - **Tap timing.** `onTileTap` runs on the same click, in every tier, with nothing awaited before it. Speech and
    crisis routing stay in `ChildTablet.handleBoardHotspot`, which this phase does not touch.
  - **Positions.** Tile order, tile count and grid columns are identical with the flag on and off, and after a tap.
    There is no layout animation, no inline transform and no framer-motion in the grid (guardrail 2).
  - **Names.** Every tile keeps its accessible name, so the existing Talk tests and synthetics are unaffected.
- **Not built in this phase:**
  - **Category colours.** Tiles carry only `kind` (phrase, letter, scale-point, safety), not a word category, and
    today's orb colour comes from the tile's column. Colouring by category needs a category on every tile, which is
    a content decision (for example a Fitzgerald-style key). It is listed as an owner decision.
  - **Haptics.** There's no native haptics plugin, iOS web views ignore `navigator.vibrate`, and vibration is a
    sensory input that would need its own caregiver setting. Deferred to Phase 5 device QA.
  - **A device tap-to-audio latency number.** That needs real hardware (Phase 5). This phase proves the refresh adds
    no step between the tap and the existing handler, and records a browser measurement of tap to speech call, flag
    off against flag on, in the PR.

### Space key and spelled words (owner request 2026-12-21, from V1-6)
The owner uses this build, so the V1-6 spelling fixes (PR #336, `docs/backlog/V1-6-talk-tap-gap-stop-choices-spelling.md`
on that branch) are added here too. **Only the spelling parts are added**; the tap gap and the Stop choices come in
with #336.
- **Space key.** It sits before Clear and Speak in both message bars, flag on and off. It adds one space after a word,
  never a leading space or two in a row. With the flag on it is tablet-size, like Clear and Speak.
- **Lower-case letters.** Spelled letters go into the message in lower case, so C-A-T is spoken as "cat". In capitals,
  `prepareSpeakableText` read any 2-6 letter word as an acronym ("C A T").
- **The code is the same as #336** (`client/src/lib/spelledMessage.ts`, `onSpace`, `onSpaceMessage`), so the two merge
  without conflicts in those parts.

## Scaling to the window size (owner request 2026-12-14)
Every screen scales with the size of the window it opens in. All of this applies only with `uiRefresh` on; with it
off, sizes and layouts are as before.

- **What the audit found** (before this change, child Talk board, flag on):

  | Window | Talk tiles visible without scrolling | Speak button on screen | Other |
  |---|---|---|---|
  | Phone 390×844 | 0 of 36 | No | Tablet header pushes the avatar button off screen |
  | Tablet landscape 1180×820 | 3 of 36 | No | |
  | Tablet portrait 820×1180 | 12 of 36 | Yes | |
  | Desktop 1920×1080 | 9 of 36 | Yes | 16px text and fixed widths leave wide empty margins |

  The board chooser sits above the tiles at every size and takes about 580px.
- **Fluid base size.** The root font size grows with the window from 16px up to 20px, using whichever of width and
  height is more limiting: `clamp(1rem, min(0.75rem + 0.3125vw, 0.583rem + 0.741vh), 1.25rem)`. That is 16px up to
  1280×900, about 17px at 1920×1080 and 20px at 2560×1440. The app sizes almost everything in rem, so text, spacing,
  tiles and page widths scale together. It never goes below 16px, so touch targets never shrink below 64px
  (guardrail 7).
- **Talk, landscape (at least 1024px wide):** two columns. The instruction, the six support words, the board chooser
  and the page tabs sit in a left column that scrolls on its own; the tiles and the message bar fill the right
  column. Each word keeps its place within a given screen (guardrail 2); the layout changes only with the window shape.
- **Talk, portrait and phones:** the existing single column. The message bar sticks to the bottom of the board and
  wraps: on a phone the message gets its own full-width row above Clear and Speak. On a phone Speak is below the
  first screen; scrolling down to the keys brings it into view, and it stays with them.
- **Tablet header on narrow screens:** it wraps onto a second row instead of pushing buttons off screen.
- **The tablet page stays put.** The polka layers reached about 150px below the window, so the page could slide up
  under a drag, a wheel or a `scrollIntoView` and hide the tablet header. While the child tablet is open the polka
  root is clipped vertically (`overflow-y: clip`, which makes no scroll container). The board still scrolls inside
  `<main>`. Every other page keeps the polka exactly as before.
- **Results after the change** (flag on, measured in the running app):

  | Window | Base size | Talk layout | Tiles visible | Speak on screen | Other |
  |---|---|---|---|---|---|
  | Phone 390×844 | 16px | one column | — | after scrolling to the keys | Header wraps to 153px; all 6 header buttons on screen; no sideways overflow |
  | Tablet landscape 1180×820 | 16px | two columns | 15 of 36 (was 3) | Yes (was no) | All 6 support words visible |
  | Tablet portrait 820×1180 | 16px | one column | 12 of 36 | Yes | All 26 letter keys on screen |
  | Desktop 1920×1080 | 17.3px | two columns | 21 of 36 (was 9) | Yes | Page is exactly the window height; header stays at the top |

  Home, `/welcome` and the dashboard have no sideways overflow at 390 or 1920. At 1920 their base size is 17.3px, so
  their text and widths grow with it.

## Owner decisions (2026-12-14)
| Decision | Outcome |
|---|---|
| Logo | **Keep the current logo.** |
| Mascot ("the symbol") | **Use the existing logo in its place.** Two mascot drafts were rejected. The logo now appears where the mascot was (Home, beside the Talk demo; `EmptyState`). |
| Colour scheme | **Keep the original colour scheme.** The refresh uses the theme's own colours (`--primary`, `--secondary`, `--accent`); no new hues. |
| Polka dot artwork | **Keep it.** The flat background was reverted; every page sits on `PolkaBackground` as on main, and Home's area cards use `card-polka`. |
| Phase 2 before V1 | **Allowed.** The front door touches no child data. It ships behind `uiRefresh`. |
| Weekly recap card | **Allowed, with modified wording.** It states logged facts about what the caregiver and child did, never a score, rank, streak or comparison, and never a judgement of the child. See "Recap wording". |
| Default tier for new families | Still open; Standard (the current default) until decided. |
| Illustrator budget | Still open. |
| Talk category colours | Still open. Needs a word category on each tile; see Phase 3. |

### Recap wording
- **Form:** "This week: Talk was opened on 4 days. 3 moments logged."
- **Facts only:** counts of things that happened, and only from data AuXel already stores.
- **Never:**
  - words that praise or judge the child ("great job", "doing better", "improved");
  - comparisons with other weeks or other children;
  - goals or streaks;
  - any banned copy.
- **No new tracking:** the card reads existing records and adds no new measurement of the child (review-rules hard rule 5).

## Responsibilities
| Unit | Responsibility |
|---|---|
| `resolveMotionTier` | A pure rule: inputs to a tier, where the most restrictive signal wins |
| `useMotionTier` | Reads the inputs (reduced motion, profile theme, Playtime settings if Playtime is on), and never throws |
| `MotionTierRoot` | Applies the tier class to `<html>` and provides the tier when `uiRefresh` is on; otherwise no class, and Standard |
| `motion/` | The only place the timing and travel limits live |
| Primitives | Render per tier. They never delay handlers, and never read behavior data. |
