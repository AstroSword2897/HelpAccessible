# GATE-1: with Learn & Play off, nothing of it shows or answers (plan 3.10, 3.12)

**Status:** fixed and tested. Build-time removal (3.11) waits on an owner decision.
**Spec:** `v1_intel` §4 (removing Playtime breaks nothing), §11.3, §13, §14.3 (no accidental exposure).

## The problems
A sweep of every V1 page and route with Learn & Play off found four leaks:

| # | What was wrong | Fix |
|---|---|---|
| G-1 | The dashboard showed **"Launch Play"** twice, in the sidebar and the mobile menu. Pressing it put the device into child mode under a Play label | Shown only when Learn & Play is on |
| G-2 | `/play` was the only Play route outside `LearnAndPlayGate` (it redirected to the tablet, which gates games) | Behind the gate |
| G-3 | Configuration showed the **Playtime settings card** | Shown only when Learn & Play is on |
| G-4 | `/api/playtime/settings` ignored the Learn & Play switch, while every other Playtime route answers 404 when it is off | Same 404 |

Also checked:
- no V1 code calls the inference service or the ML pipeline;
- other files that mention Playtime render it only inside gated panels.

## Release flags
- **The RAG flag:** `ragEvidence` is in the feature registry, read by `server/rag/ragEnabled.ts`, and off in
  `release/v1.0.features.json`. It turns on only when the RAG evaluation in v1_intel §7.7 passes (A-15).
- **The manifest check (3.12):** CI's "Release manifest matches V1.0" step resolves every flag with production
  settings and compares the result with `release/v1.0.features.json`. Changing any expected value fails it.

## One meaning of "production" (D-12)
**The problem:**
- The feature registry counted only `NODE_ENV=production` as production. Storage, TLS and sign-off also accept
  `AUXEL_ENV=production`. So a deployment marked production only by `AUXEL_ENV` turned Learn & Play on, because unset
  flags fell back to development defaults.
- `NODE_ENV=Production`, with a capital P, didn't count either.

**The fix:**
- The registry now uses the single rule in `shared/service-auth/policy.ts` (`isProductionEnv`), which ignores case and
  spaces.
- `scripts/release-manifest.ts` treats the client build as production under the same rule, because `vite build`
  always embeds `PROD`.

## How we know it works
Each fix has its own test, and the test fails if the fix is reverted:

| Behaviour | Test |
|---|---|
| `/api/playtime/settings` answers 404 `FEATURE_DISABLED`, and nothing under it reads storage | `server/routes/registerPlaytimeSettingsRoutes.test.ts` |
| No "Launch Play" with the flag off; present with it on | `client/src/components/layout/DashboardLayout.nav.test.tsx` |
| `/play` shows "Games are not on right now" | `client/src/App.playGate.test.tsx` |
| Configuration has no Playtime settings | `client/src/pages/dashboard/Configuration.playtimeGate.test.tsx` |
| `ragEvidence` is off by default, on only for an explicit on value, and off for an invalid value | `server/rag/rag.test.ts` |
| `AUXEL_ENV=production` alone, any casing, counts as production | `shared/featureRegistry.test.ts` ("production by …") |

The manifest check matches V1.0 in every case:
- `AUXEL_ENV=production` alone;
- `NODE_ENV=production` alone;
- both together;
- `NODE_ENV=Production`.

With `NODE_ENV=development` it reports the difference.

## Still open
**3.11, build-time removal:** waits on the owner's decision about which modules must be absent from the shipped app.
The recommendation is the Playtime and Learn bundle.
