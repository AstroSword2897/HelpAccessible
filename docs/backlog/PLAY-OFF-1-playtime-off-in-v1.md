# PLAY-OFF-1: Playtime is off in V1 everywhere unless turned on explicitly (owner, 2026-12-24)

## Owner request

"remove the playtime feature from v1 for now", and "get rid of that image in playtime". The image is the large star
above "Learning Time!" on the child tablet's lesson card (a screenshot from :3000).

## What was wrong

- **The release manifest already ships Playtime off:** `release/v1.0.features.json` has `learnAndPlay: false`, and
  production builds hide it.
- **Outside production it showed anyway:**
  - The registry's development default for `learnAndPlay` is `true` (`shared/featureRegistry.ts`). Any run without
    `NODE_ENV=production`, such as the local :3000 copy, therefore showed it.
  - The caregiver sidebar showed "Learn & Play" and "Launch Play", and the tablet showed My World with its
    "Learning Time!" lessons.

## Intended behaviour

| Where | Before | After |
|---|---|---|
| Production build, flag unset | Off | Off (unchanged) |
| Development or test run, flag unset | On | **Off** |
| `ENABLE_LEARN_AND_PLAY=1` / `VITE_ENABLE_LEARN_AND_PLAY=1` set | On | On (unchanged: the way to work on Playtime) |
| Features that require it (theme resolver, caregiver override, kid onboarding, illustrated world, game feel) | Followed the parent | Follow the parent: off unless it is turned on |
| Lesson card ("Learning Time!") | Large star above the title | No star; title and lesson unchanged |

**Unchanged:**

- Talk and the caregiver dashboard.
- The release manifest.
- The Playtime code itself: nothing is deleted. It can return by setting the variable.

## Governance

- **The owner asked for this.** No stored data, no migration, no BLM, adaptive or walled-file change.
- **The tablet still offers Talk only when Playtime is off.** That is the existing S3-2 path; this change only makes
  that path the default outside production as well.
- **Tests that exercise Playtime itself set the variable explicitly,** so they keep testing it.

## Responsibilities

| Unit | Change |
|---|---|
| `shared/featureRegistry.ts` | `learnAndPlay.developmentDefault` becomes `false` |
| `client/src/pages/child/tablet/LearnModePanel.tsx` | The star above "Learning Time!" is removed |
| Tests that need Playtime on | Set `ENABLE_LEARN_AND_PLAY` / `VITE_ENABLE_LEARN_AND_PLAY` explicitly |

## Tests

- **Registry:** unset outside production is off, `1` is on, an invalid value is off. Features that require Playtime
  are off when it is unset.
- **Lesson card:** no star image above "Learning Time!".
