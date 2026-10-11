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
- It writes a JSON record: commit, time, mode, and for every feature its server and client state
  and why (`env`, `default`, `invalid`, `parent_off`).
- It reports **conflicts**: the server and client disagree, or a value is invalid.
- `--expect release/v1.0.features.json` exits non-zero when any feature differs from the approved
  V1.0 decision, or when there's any conflict.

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
| `test/synthetics` `assert_v1_exclusions` + `release_v1_exclusions.yaml` | Exit criterion: Learn & Play unreachable by UI, deep link and API; Talk works |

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
- **Synthetics, both flags `0`:**
  - `/api/learn-and-play/config` → 404 `FEATURE_DISABLED`;
  - `/play` deep link → the unavailable page, not Playtime;
  - no Playtime tab on the tablet;
  - a Talk tile works.
  - With Learn & Play on, the journey reports itself untestable (blocked), not failed.

## 6. Open decisions (not taken here)

- **Build exclusion (v1_intel §13.1):** should the V1 binary physically omit the Learn & Play
  pages? That means lazy or conditional imports, so Rollup drops them, plus an artifact check in
  Step 9. Until then the manifest marks them "runtime-disabled, present in bundle".
- **`AUTH_VERIFY_VIA_SERVICE`, `AAC_VIA_SERVICE`, `ASSESSMENT_VIA_SERVICE`** are infrastructure
  routing, not product features. They stay outside the registry.

## 7. Evidence

_Filled in after implementation._
