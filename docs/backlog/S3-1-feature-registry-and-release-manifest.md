# S3-1: one feature registry, safe production defaults, and a release manifest

_Tier A for the configuration rules (a misread flag could expose an unreleased child-facing
feature); Tier B otherwise. Branch `feat/s3-feature-registry` from `origin/main` @ `a6e4ce5`. Plan:
ACTIVE PLAN, Step 3. Authority: `docs/v1_intel` Part II §11.3, §12 Phases 3–5, §13, §14.3, and
amendments A-1/A-2/A-7._

## 1. Current state (inventory, 2026-10-10)

| Feature (v1_intel §13) | Code today | Flag | Enforcement |
|---|---|---|---|
| Talk AAC, caregiver/therapist interface, BLM | Shipped | None (always on) | n/a |
| Crisis Engine | Shipped | None (always on), A-1 | n/a |
| Playtime + Learn (A-2), including `/play/routine` | `client/src/pages/learn-and-play/*`, `registerLearnAndPlayRoutes`, `registerPlayCommRoutes`, `registerPlaytimeSessionRoutes` | Server `ENABLE_LEARN_AND_PLAY` (`server/learnAndPlayEnabled.ts`); client `VITE_ENABLE_LEARN_AND_PLAY` (`client/src/lib/learn-and-play/featureFlag.ts`) | Server: the three route groups answer 404 `FEATURE_DISABLED`. Client: `LearnAndPlayGate` in `App.tsx`; the tablet's Playtime tab and header buttons |
| Playtime sub-features | Theme resolver, caregiver override, kid onboarding, illustrated world, game feel | `LAP_*` (`server/lapThemeFlags.ts`) | Read only inside Learn & Play routes |
| OpenAI assessment analysis | `registerAssessmentRoutes` | `ASSESSMENT_AI_ANALYSIS` on the VERIFY-4 branch (not merged yet) | Route |
| Sequential RL, RAG | **Not implemented** | None | n/a |
| Advanced pipeline (mlplatform) | `assessmentCompletedConsumer` acknowledges envelopes only | None | n/a |

**Defects against v1_intel §11.3 and §14.3** ("missing or invalid configuration must never
implicitly enable experimental features"):
1. Outside production, an **invalid** value enables Learn & Play. Both
   `ENABLE_LEARN_AND_PLAY=maybe` and `VITE_ENABLE_LEARN_AND_PLAY=yes ` count as on, because only an
   explicit off disables. The same applies to `LAP_THEME_RESOLVER` and `LAP_CAREGIVER_OVERRIDE`.
2. Each flag is parsed by its own copy-pasted function. There's no single list of release-controlled
   features, and no record of which ones a build had.
3. The server and client flags are independent. Production can serve the Playtime UI while the API
   answers 404 (or the reverse), and nothing reports the conflict.
4. **Build inclusion:** the Learn & Play pages are imported statically in `App.tsx`. A V1 build
   hides them at runtime, but they're still in the bundle. v1_intel §13.1 requires that to be known
   and tested separately. Physically excluding them is a separate decision (see §6).

## 2. Intended behaviour

**`shared/featureRegistry.ts`** lists every release-controlled feature. For each one it records:
- the id and label;
- the server env var, and the client (Vite) env var where there is one;
- the parent it requires;
- the development default;
- the V1.0 decision.

**Resolution rules**, the same on server and client:

| Value | Production | Outside production |
|---|---|---|
| `1` / `true` / `yes` (any case, trimmed) | on | on |
| `0` / `false` / `no` | off | off |
| Unset | **off** | the feature's development default (today's behaviour) |
| Anything else (invalid) | **off**, reported | **off**, reported (was on) |
| Parent feature off | **off** | **off** |

**Existing functions keep their signatures:** `isLearnAndPlayEnabled`, `isLearnAndPlayUiEnabled`
and the `isLap*Enabled` functions now resolve through the registry.

**Release manifest** (`shared/releaseManifest.ts`, CLI `scripts/release-manifest.ts`,
`npm run release:manifest`):
- It writes a JSON record: commit, time, `mode` (`{server, client}`, each `production` or
  `development`: how unset flags resolve), and for every feature its server and client state and
  why (`env`, `default`, `invalid`, `parent_off`).
- It reports **conflicts**: the server and client disagree, a value is invalid, or the two sides
  run in different modes (a development bundle turns its unset client flags on).
- `--expect release/v1.0.features.json` exits non-zero when any feature differs from the approved
  V1.0 decision, when the file names a key that isn't a release-controlled feature (a misspelling
  would otherwise check nothing), or when there's any conflict.
- CI (`behavior-gates`) runs it with `NODE_ENV=production` and no flags, so a change to a
  production default fails the PR. The deployed environment is checked with the same command at
  release time.

**`release/v1.0.features.json`:** every registry feature is off for V1.0 (A-2). Talk, crisis,
caregiver, BLM and the safety gate aren't flags; they're always on.

## 3. Governance

- `docs/v1_intel` §14:
  - 3: no accidental exposure;
  - 4: no client-only security (server gating is unchanged and stays authoritative);
  - 6: no untracked configuration (the manifest).
- Nothing is deleted. All Learn & Play code stays (§14.1).

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `shared/featureRegistry.ts` | The registry, `parseFlagValue`, `resolveFeature` |
| `shared/releaseManifest.ts` | Builds the manifest and compares it with an expected file |
| `scripts/release-manifest.ts` | CLI: prints the manifest; `--expect <file>` exits 1 on any mismatch or conflict |
| `release/v1.0.features.json` | The approved V1.0 feature decisions |
| `server/learnAndPlayEnabled.ts`, `server/lapThemeFlags.ts`, `client/src/lib/learn-and-play/featureFlag.ts` | Delegate to the registry |

## 5. Tests (red first where behaviour changes)

- **Registry:**
  - the table above, row by row, for production and outside it;
  - invalid values are off and reported;
  - a parent that's off turns its child features off;
  - every feature has an env var and a V1 decision.
- **The existing tests** for `isLearnAndPlayEnabled` and `isLearnAndPlayUiEnabled` still pass.
  New cases: an invalid value is off outside production (red before).
- **Manifest:**
  - a matching configuration passes;
  - a feature on where V1.0 says off fails;
  - server and client disagreeing is a conflict;
  - an invalid value is a conflict.
- **The exclusion journey** (Learn & Play unreachable by API, deep link and tablet; Talk works) is
  S3-2, not here: it can't pass until the tablet stops showing Playtime. Tracing it found that
  the tablet offers a Playtime tab whatever the flag says (S3-2 §1).

## 6. Open decisions (not taken here)

- **Build exclusion (v1_intel §13.1):** should the V1 binary physically omit the Learn & Play
  pages? That means lazy or conditional imports, so Rollup drops them, plus an artifact check in
  Step 9. Until then the manifest marks them "runtime-disabled, present in bundle".
- **`AUTH_VERIFY_VIA_SERVICE`, `AAC_VIA_SERVICE`, `ASSESSMENT_VIA_SERVICE`** are infrastructure
  routing, not product features. They stay outside the registry.

## 7. Evidence (2026-10-10)

**Red before the fix:** the invalid-value cases in `learnAndPlayEnabled.test.ts` and
`featureFlag.test.ts` failed ("expected true to be false"): `ENABLE_LEARN_AND_PLAY=maybe` and
`VITE_ENABLE_LEARN_AND_PLAY=maybe` enabled Learn & Play outside production. The registry and
manifest tests had no module to import.

**Green after:** registry and manifest 22/22; with the two existing flag tests, 34/34 in the
related set.

**Manifest CLI, run by hand** (`NODE_ENV=production`):
- nothing set → "matches release/v1.0.features.json", exit 0;
- `ENABLE_LEARN_AND_PLAY=1` → exit 1: "learnAndPlay: enabled, but release expects disabled" and
  "server on but client off";
- `ENABLE_LEARN_AND_PLAY=maybe` → exit 1 (invalid value).

**Mutation checks** (isolated worktree, clean tree before and after at `7c93497`; restored with
`git checkout --`). All 6 killed:

| # | Mutation | Killed by |
|---|---|---|
| R1 | An invalid value falls through to the default | 5 tests |
| R2 | Production uses the development default when unset | 8 tests |
| R3 | A feature ignores its parent being off | 1 test |
| R4 | Server/client disagreement not reported | manifest test |
| R5 | A feature missing from the release file ignored | manifest test |
| R6 | Conflicts don't fail the comparison | manifest test |

**Runs:**
- `tsc`: clean; `ci-eslint-new`: no new errors.
- Local CI mirror (`ci.yml`): 23/23 at `7c93497`, 4551 unit tests with Postgres.
- Extra jobs: 10/10, with Semgrep 0 findings.

**Not done here, by design:** the V1 exclusion journey (S3-2); build exclusion of the Learn & Play
pages from the bundle (§6 decision); the manifest isn't wired into a release workflow yet (Step 9).

## 8. Review round 2 (2026-10-14): every registered flag is read through the registry

_Tier A for this item (child data leaving the system). Found in review of the pushed PRs._

**Problem.** `assessmentAiAnalysis` (`ASSESSMENT_AI_ANALYSIS`) was registered and listed in
`release/v1.0.features.json`, but no code read it through the registry. On this branch alone the
OpenAI call in `registerAssessmentRoutes.ts` ran whenever `OPENAI_API_KEY` was set, while
`release:manifest --expect` reported the feature off. VERIFY-4 adds the gate, but with its own
parser (`server/assessment/flags.ts`), so the manifest and the code could still disagree.

**Intended behaviour.**
1. **Merge order: VERIFY-4, then this PR.** This branch includes VERIFY-4, and VERIFY-4's
   `isAssessmentAiAnalysisEnabled` now asks the registry (`isFeatureEnabled("assessmentAiAnalysis")`).
   The values mean the same as before (`1`, `true`, `yes` on; unset or anything else off; off by
   default in development and production).
2. **A wiring test** (`shared/featureRegistry.wiring.test.ts`) fails when a registered feature is
   not read through `isFeatureEnabled`/`resolveFeature` anywhere in the app, or when app code reads
   a registered variable directly. The manifest can then only report what the code does.

**Not in this change (owner decision):** other release-relevant flags are not registered yet:
`ASSESSMENT_ITEM_CAPTURE`, `ASSESSMENT_RASCH_SHADOW`, `ASSESSMENT_CAT_SHADOW`,
`ASSESSMENT_ADAPTIVE_SCORING`, `VITE_AAC_VIA_SERVICE`, `VITE_ASSESSMENT_VIA_SERVICE`. Their V1
values (the assessment ones are off under A-8 and the advanced-pipeline exclusion; the two
`VIA_SERVICE` ones are an architecture choice) need confirming before they go in the manifest.

**Evidence (2026-10-14).**
- *Red before:* the wiring test failed for `assessmentAiAnalysis` (never read through the registry)
  and for `server/assessment/flags.ts` (read `ASSESSMENT_AI_ANALYSIS` directly). The other 13
  checks passed: every other flag already went through the registry.
- *Green after:* 15/15 wiring checks; 54/54 across the registry, assessment and assessment-route
  tests, including VERIFY-4's own gate tests; typecheck and ESLint clean.
- *Mutations* (clean before and after, restored with `git checkout --`). Both killed:
  R1, AI analysis on by default in development (2 tests); R2, the route ignores the gate (1 test).
