# Playtime device QA waiver (EXPIRES Week-1 Day 2)

**Status:** Engineering-preview waiver only. It **expires at the end of Week-1 Day 2** and cannot be used to justify raising `LAP_ILLUSTRATED_WORLD_PERCENT` above 0.

After Day 2 the only acceptable evidence is a dated [`PLAYTIME_DEVICE_CHECKLIST.md`](./PLAYTIME_DEVICE_CHECKLIST.md) run by QA on real hardware, or a new dated waiver signed by QA (not by engineering).

## What automation already covers

Run by `npm run playtime:preflight`:

- Asset paths + weight budget (`ci-lap-theme-assets.sh`, `playtime-asset-budget.sh`)
- Theme resolution / override / audit route behaviour
- Scoring isolation and BLM wall checks
- `StorybookFrame` layer stack: decorative layers `aria-hidden`, `pointer-events: none`, interactive layer above all but non-tappable `fg`
- `TrialCanvas` a11y: named buttons in a labelled group, ≥64px targets, keyboard completion, single-response lock
- Sensory rules: reduced-motion → 0 particles; Quiet Mode → 0 particles; unknown child calm by default; particle cap 24
- RUM helpers: UA classification, POST shape, interactive-ms measurement

## What automation cannot cover (Day 2 human work)

- Real iPad Safari iOS 16+ and Android Chrome tablet: interactive ≤ 4 s cold, steady fps ≥ 30
- VoiceOver / TalkBack actually completing a trial with a real screen reader
- Physical viewports 768×1024, 1024×768, 390×844
- AAC / Neutral Stop reachable by touch over the illustrated layers

**Deferred (not a Week-1 exit):** full Playwright golden matrix (`theme × domain × state`). Ticket it; do not expand Week 1.
