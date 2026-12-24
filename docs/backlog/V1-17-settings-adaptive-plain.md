# V1-17: settings say in one plain sentence how the tablet adapts, and link to Progress

## Owner decision (2026-12-23)
Question: should the settings page's "Adaptive engine baseline" section become one plain sentence with a link to
Progress?

Answer: yes.

This follows the earlier menu decision: caregivers see their child's progress, not the engine.

## Today (origin/main f223fdd0)
`client/src/pages/dashboard/Configuration.tsx` has a card titled "Adaptive engine baseline". It shows:
- a "What happens when I save?" expander;
- engine values in engine words: "Landscape", "Visible Modes", "Max Choices", "Allowed actions", "Single focus",
  "Transition gate", and "Session load" with two decimals;
- a "See why" button to `/dashboard/adaptive`.

When there is no adaptive state yet, it shows "Save a profile and complete the setup questionnaire to see how the
tablet will adapt."

## Intended behaviour
- **That card is replaced by one card holding one sentence:** "The tablet adjusts as your child uses it, and you can
  see how they are doing in Progress."
- **"Progress" is a link to `/dashboard/progress`,** the page the caregiver menu already calls Progress.
- **None of the engine values or words are shown in settings any more:** landscape, modes, choices, actions, focus,
  transition gate, session load, "See why".

## What does not change
- **The tablet's adapting:** the settings page only stops displaying it.
- **The `/dashboard/adaptive` page.** It stays reachable by its address, as decided on 2026-10-27. No link to it is
  added or removed elsewhere.
- **Every other settings card,** and saving.
- **`AdaptiveExplainability.tsx`:** not touched.

## Class and module responsibilities
- **`Configuration.tsx`** renders the sentence and the link. It no longer reads `useAdaptiveState`, because nothing on
  the page uses it. The `AdaptiveStat` helper and the `BrainCircuit` icon import go too, since only that card used
  them.

## Tests
In `client/src/pages/dashboard/Configuration.playtimeGate.test.tsx`, which already renders the real page:
- **The sentence is shown,** and its "Progress" link points to `/dashboard/progress`.
- **The old card is gone:** its heading, the empty-state line and "See why" are absent.
- **The engine words are absent even when adaptive state is available:** the test supplies a full UI contract, so the
  old card would have shown them.
