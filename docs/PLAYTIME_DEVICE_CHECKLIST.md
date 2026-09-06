# Playtime device QA checklist (manual, Week-1 Day 2)

Run by QA on **real hardware**. This is the only evidence that unlocks `LAP_ILLUSTRATED_WORLD_PERCENT > 0`. The engineering waiver ([`PLAYTIME_DEVICE_QA_WAIVER.md`](./PLAYTIME_DEVICE_QA_WAIVER.md)) expires at the end of Day 2 and cannot substitute for this run.

Automated coverage runs first — do not start manual QA until it is green:

```bash
npm run playtime:preflight
```

Full Playwright golden matrix is **deferred** (not a Week-1 exit).

## Setup

1. Serve a production build against the beta environment.
2. In the caregiver dashboard, set the theme override for the test child (Train Station, then Dino Dig).
3. Enable the illustrated world for the test child only (`LAP_ILLUSTRATED_WORLD=1`, percent covering that `childId % 100`).

## Devices / browsers

- [ ] iPad Safari iOS 16+
- [ ] Android Chrome tablet API 29+
- [ ] Desktop Chrome
- [ ] Desktop Safari

## A11y / sensory

- [ ] VoiceOver completes a trial (swipe to each choice, double-tap to answer; the spoken name matches the choice)
- [ ] TalkBack completes a trial
- [ ] External keyboard: Tab reaches each choice, focus ring is visible, Enter answers
- [ ] `prefers-reduced-motion` on: no parallax, no particles, trial still completable
- [ ] Quiet Mode on: particles 0, trial still completable
- [ ] AAC row and Neutral Stop are tappable while the illustrated layers are visible

## Viewports

- [ ] 768×1024
- [ ] 1024×768
- [ ] 390×844

## Perf (iPad-class, cold load)

Read the real numbers from RUM rather than estimating — see [`runbooks/playtime-visual-rollback.md`](./runbooks/playtime-visual-rollback.md).

- [ ] Interactive ≤ 4 s cold (`lap_activity_interactive_ms`)
- [ ] Steady fps ≥ 30 after first paint (`lap_fps_below_30_total / lap_fps_sample_total` ≈ 0 for this device)
- [ ] First-activity asset transfer ≤ 1.2 MB (DevTools network, filter `/assets/themes/`)

## Themes

- [ ] `train_station` illustrated path
- [ ] `dino_dig` illustrated path
- [ ] Caregiver override change is reflected on the child device after reload
- [ ] Theme does not change mid-activity (pinned until the activity ends)

## Failure handling

- [ ] Airplane mode on load: "You're offline" message, retry works, no Train Station flash
- [ ] API 500 on theme resolution: explicit fallback prompt, no silent wrong world

## Sign-off

QA: _not recorded_  
Date: _not recorded_  
Devices/OS versions tested: _not recorded_  
Defects filed: _not recorded_

**Any unchecked box in A11y/sensory or Perf blocks the rollout.** Record the decision in [`PLAYTIME_STATUS.md`](./PLAYTIME_STATUS.md).
