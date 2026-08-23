# Learn & Play — My World / play-comm

**My World** is naming for Playtime communication enhancements inside Learn & Play. It does not replace the child tablet Talk boards or the caregiver ABC / behavioral learning pipeline.

## Surfaces (logical → concrete)

| Spec / logical | Concrete host |
|----------------|---------------|
| Calm play home / compose | `/child?mode=games` + `/play/*` via [`PlayLayout`](../client/src/components/learn-and-play/PlayLayout.tsx) → [`PlayCommShell`](../client/src/components/learn-and-play/play-comm/PlayCommShell.tsx) |
| Fast support / repair | Sibling trays in `PlayCommShell` (galaxy stays in `children`) |
| Quiet Mode | Client overlay (`shared/learn-and-play/play-comm/quietMode.ts`); Quiet Palette CSS tokens |
| Partner / review / context plans | Caregiver Learn & Play + instructional review queue (follow-up); optional `/dashboard/learn-and-play/context-plans` |

## Module map

```
shared/learn-and-play/play-comm/
  types.ts, schemas.ts, events.ts, errors.ts, bannedFields.ts
  quietMode.ts, repairActions.ts, helpMeSayMore.ts
  core40/          # catalog + deterministic AAC shadow ranking
  functionalSupport/  # plans, defaults, explicit context gate
```

## Rules (do not violate)

1. Never edit `shared/behavior/**` or ABC create side-effects for play-comm features.
2. Never call `storage.createBehaviorEvent` from play-comm handlers.
3. Never select FunctionalSupportContext from device inactivity, speech latency, message rejection, or pattern IDs — only `explicit_child_selection` / `explicit_partner_selection`.
4. Banned payload fields: `engagementScore`, `complianceFlag`, `behaviorSeverity`, `avoidanceDetected`, `cognitiveProcessingSpeed`, `emotionEstimate` (see `bannedFields.ts` + `scripts/ci-no-play-comm-banned-fields.sh`).
5. Quiet Mode never emits `SENSORY_OVERLOAD_DETECTED`; `moreWordsPathVisible` must stay true.
6. Stop never auto-navigates to support takeover.

## Related docs

- [GOVERNANCE.md](./GOVERNANCE.md) — ownership / RFCs
- [BEHAVIORAL_LEARNING.md](./BEHAVIORAL_LEARNING.md) — ABC pipeline (untouched by play-comm)
- [LEARN_AND_PLAY_PRIVACY.md](./LEARN_AND_PLAY_PRIVACY.md) — LAP flags and learner-safe APIs
- [LEARN_AND_PLAY_PR8_KNOWN_LIMITATIONS.md](./LEARN_AND_PLAY_PR8_KNOWN_LIMITATIONS.md) — in-memory trials, etc.
- [CONTRIBUTING.md](../CONTRIBUTING.md) — change lifecycle
