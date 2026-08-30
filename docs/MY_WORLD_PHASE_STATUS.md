# My World MVP — phase status

**Living document.** Update the status tables in the same change that moves a
row. Status vocabulary is **Pass / Fail / Blocked / Not started** only, and every
Pass needs evidence: a file path, a test name, a grep, or an HTTP trace.

This tracks the four-phase My World MVP plan. It is **not** the same axis as
[PLAY_COMM_PRODUCTION_AUDIT.md](PLAY_COMM_PRODUCTION_AUDIT.md), whose
percentages track an internal A/B/C delivery plan for the play-comm subsystem.
Read the audit for subsystem readiness and this file for MVP phase progress.
Module inventory snapshot: [PLAYTIME_NOTES.md](PLAYTIME_NOTES.md).

---

## Named invariants

### `AAC_ALWAYS_AVAILABLE`

**Statement.** On every Learn-and-Play-enabled child-facing surface, the AAC
board is present and interactive. Its presence may never be conditioned on:

- composer visibility (`composeOpen`),
- the adaptive presentation state (`presentation.composeAccess`),
- the adaptive action set (`allowedActions`, including an empty set),
- whether a lesson or activity is running,
- Quiet Mode (a reduced top-12 subset still satisfies the invariant),
- whether games or prompts are currently permitted (`canStartGames`,
  `canStartPrompts`).

**Test.** `AAC_ALWAYS_AVAILABLE` in
[client/src/components/learn-and-play/play-comm/aacAlwaysAvailable.test.tsx](../client/src/components/learn-and-play/play-comm/aacAlwaysAvailable.test.tsx).
The test drives the real `usePlayCommChrome` and `usePlayCommComposeSlots`;
mocking the chrome hook there would make the invariant unfalsifiable. Verified
falsifiable: restoring the previous gate
(`&& presentation.composeAccess && composeOpen`) fails 7 of its 8 cases, the
8th being the flag-off negative control.

**Enforcement point.**

```115:119:client/src/hooks/learn-and-play/usePlayCommChrome.ts
  const aacEnabled = enabled && childId != null && sessionId.length > 0;
  /** Composer/transcript visibility only. */
  const composerVisible = composeOpen && presentation.composeAccess;
```

`usePlayCommComposeSlots` returns `core40Slot` whenever `enabled`, and returns
`composeSlot` / `helpMeSayMoreSlot` only when `composerVisible`. `PlayCommShell`
already renders `core40Slot` as an independent sibling of `composeSlot`.

**Scope boundaries.**

- Asserted for **LAP-enabled sessions only**. When `isLearnAndPlayUiEnabled()`
  is false, the legacy Talk board (`TalkModePanel`) is the AAC surface. Covered
  by the negative-control case.
- Under `MINIMAL_OVERLOAD` the My World tab is **absent** by design, and the
  invariant is satisfied by the Talk board. Asserted in
  `ChildTablet.functional.test.tsx` ("Talk tab and tiles stay when adaptive
  contract is MINIMAL_OVERLOAD").
- The drawer is disabled for the brief window before `usePlayCommDraft` resolves
  `ready`, because a tap accepted earlier would be overwritten by the restored
  draft. Presence is never gated on `ready`.

**Known residual gap.** `maxSimultaneousChoices` / `choiceLimitCap` from the
adaptive contract is not yet honoured by the Core 40 drawer. Tracked in Phase 1
follow-ups below, not by this invariant.

---

## Scoping decisions (confirmed with product owner)

| Decision | Rationale |
| --- | --- |
| Learn + Play merge is **client-only** | The shared `adaptiveModeSchema` stays `communicate \| prompts \| games`. Adaptive snapshots, replay, and storage parity are untouched, so no migration and no replay divergence. |
| `TabletMode` is `communicate \| world` | Client-side IA only. `adaptiveModeForTabletMode` in `ChildTablet.tsx` maps `world` to `games` before any `MODE_SWITCH_REQUESTED` emit or tablet event, because `payload.mode` is validated by `adaptiveModeSchema`. |
| Merged tab visibility derives from `visibleModes` containing `prompts` or `games` | Preserves the documented overload behaviour: the merged tab disappears exactly when both tabs it replaced would have. |
| `interfaceType: "simple"` hides the lesson section, not the tab | Previously simple profiles lost the Learn tab entirely. They now get My World with `showLessons: false`, so the galaxy and AAC stay reachable. |
| Legacy `?mode=` aliases still resolve | `world \| games \| play \| prompts \| learn` all land on My World; `talk \| communicate` on Talk. Keeps `DashboardLayout`, the `PlayHome` redirect, the `DomainPlay` back-link, and `stopWorkflow`'s `/child?mode=talk` working. |
| Per-section error boundaries live **inside** `MyWorldPanel` | A galaxy or lesson crash leaves `PlayCommShell` and the AAC drawer mounted. Asserted in `ChildTablet.errorBoundary.test.tsx`. |

---

## Phase 1 — Foundation

| # | Item | Status | Evidence |
| --- | --- | --- | --- |
| — | IA prerequisite: merge Learn + Play into one My World surface | **Pass** | `MyWorldPanel.tsx`; `MyWorldPanel.test.tsx`; `ChildTablet.functional.test.tsx` mode-switch, `mode=world` refresh, and legacy-alias cases. |
| 1 | `AAC_ALWAYS_AVAILABLE` | **Pass**, pending human sign-off | See the invariant section above. |
| 2 | Extend the scoring halt beyond `stop_requested` in `onLearnerSupport` | **Not started** | Today only `stop_requested` halts lesson state; the other five learner support actions do not. |
| 3 | Photo + phrase-shelf modalities in the composer | **Not started** | `MessageSegment` already types `photo` and `precomposed_phrase`; no composer UI. Scoping decision still open. |
| 4 | High-contrast option | **Not started** | — |

### Phase 1 follow-ups recorded, not in scope for the current change

- `LearnModePanel` keeps its own Break / Stop / Help buttons, which now sit
  beside the Fast Support tray in the merged surface. Redundant, not unsafe.
- `Core40Drawer` ignores the adaptive `choiceLimitCap` / `maxSimultaneousChoices`
  floor.
- `--surface-card: #ffffff` is a pure-white default, against the sensory brief.
- `acknowledge()` speaks aloud by default; the brief requires audio to be
  explicit opt-in.
- The Core 40 catalog has no icon artwork, so symbol style / size /
  labels-under-symbols customisation cannot be built yet.

---

## Phase 2 — Blended interaction and repair

Not started. Do not begin before Phase 1 human sign-off.

## Phase 3 — Partner support and review governance

Not started. Known gaps already recorded in the production audit: review queue
has eight kinds where the plan specifies five, the `defer` decision action is
missing, and Partner Mirror lacks live symbol mirroring, transcript gating, and
privacy controls.

## Phase 4 — Post-MVP

Not started.

---

## Verification commands

```bash
npx vitest run client/src/components/learn-and-play client/src/pages/child client/src/hooks/learn-and-play
npm run check:instructional-all
npm test
```

`check:instructional-all` matters for this surface because it runs
`ci-no-play-comm-banned-fields.sh` and the instructional-safety greps that
protect the overload invariant.
