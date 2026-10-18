# GATE-1 (plan 3.10 and 3.12): release gating beyond the tablet

**Status:** Done on `feat/3-10-release-gating` (2026-10-17). Implemented first, then verified (owner's instruction).
**Spec:** `v1_intel` §4 (removing Playtime breaks nothing), §11.3, §13, §14.3 (no accidental exposure).

## Findings (sweep of V1 pages and routes with Learn & Play off)

| # | Finding | Severity | Fix |
|---|---|---|---|
| G-1 | The dashboard showed **"Launch Play"** twice (sidebar and mobile menu) in V1, where Playtime is excluded; pressing it put the device into child mode under a Play label | Medium (§14.3 exposure, misleading) | Shown only when Learn & Play is on |
| G-2 | `/play` was the only Play route outside `LearnAndPlayGate` | Low (it redirects to the tablet, which gates games) | Behind the gate |
| G-3 | The Configuration page rendered the **Playtime settings card** in V1 | Medium (§14.3) | Rendered only when Learn & Play is on |
| G-4 | `/api/playtime/settings` ignored the Learn & Play kill switch (every other Playtime route answers 404 when it is off) | Low-Medium | Same 404 gate |

Checked and clean: no V1 code calls the inference service or the ML pipeline (sequential RL and the advanced pipeline are unreachable); the other V1 files that mention Playtime only render it from gated panels.

## Release flags
- `ragEvidence` is registered (read through the registry by `server/rag/ragEnabled.ts`) and listed in `release/v1.0.features.json` as off. It turns on in the V1.0 manifest when the §7.7 evaluation passes (A-15).
- **3.12:** CI step "Release manifest matches V1.0" resolves every flag with production settings and compares against `release/v1.0.features.json`. Changing one expected value fails it (exit 1).

## Not done here
- **3.11 build-time exclusion:** waits for the owner's decision on which modules must be absent from the binary (recommended: the Playtime and Learn bundle).

## Verification
- Typecheck clean; feature registry tests 35/35 (the wiring test requires every flag to be read); the production manifest matches; the full unit suite fails only the 3 Talk tests already failing on `dev`; no new ESLint errors.
