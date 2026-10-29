# AuXel review rules

Read by the `deep-review` plugin's reviewers. Each rule has a severity. A violation is only a finding when the rule clearly covers the changed code.

## Threat model and sensitive data
- **Users:** caregivers, children (using a tablet in child mode) and linked therapists. Treat caregivers as possibly careless or malicious towards other families, and the child as an untrusted user of the tablet in the worst case scenario.
- **Sensitive data:** child PII, behavior events and ABC free-text notes, crisis events, voice samples and embeddings, session and invite tokens, password hashes, PINs.
- **Cross-family access is always a blocker.** Every route that takes a `childId` must check it with `assertChildAccess` or an ownership check, and child-mode routes must use the child pinned to the session, never a client-supplied id.

## Hard rules
1. **Talk/AAC is always reachable (blocker).**
   - `communicationAlwaysAvailable` stays literal `true`.
   - No change may hide, delay or gate Talk (see `wouldHideTalk` in `shared/instructional-safety/evaluate.ts`). This includes screen-time locks, Quiet time, Playtime and Core Access.
2. **Playtime and play-comm are behavior-blind (blocker).**
   - Playtime code must not read or write behavior data, and must not import `shared/behavior/engine/`, `interventionRules.ts`, `journeyEngine.ts`, `adaptiveEngine.ts` or `crisisEngine.ts`.
   - Playtime branches must not modify those files.
3. **No ML or LLM in decisions (blocker).**
   - No LLM output in `PATTERN_INTERVENTION_MAP`.
   - No `source: "ml"`.
   - Function hypotheses stay `confirmed: false`.
4. **Recommendations are derived (high):** there is no `behavior_recommendations` table or source of truth.
5. **Banned fields (high):** `engagementScore`, `complianceFlag`, `behaviorSeverity`, `avoidanceDetected`, `cognitiveProcessingSpeed`, `emotionEstimate`, `cognitiveLoadScore`, and their snake_case forms.
6. **Banned user-facing copy (medium):** stress, overwhelmed, dysregulated, anxiety, meltdown, noncompliance, motivation. This applies to UI strings, notifications and caregiver copy, not to code identifiers or internal docs.
7. **Registries stay in sync (high):**
   - A new `INTERVENTION_CATALOG` id needs an `INTERVENTION_STRATEGY_MAP` entry.
   - A new policy needs a `POLICY_STRATEGY_MAP` entry.
   - The engine inventory doc must be regenerated (`npm run check:engine-inventory` must show no diff).
8. **Themes (medium):**
   - Use `themeLabel()` and never hard-code theme names.
   - Never store `themeId: "default"`; it's only a render fallback.
   - `calculateStars` takes no theme.
9. **Kid-preference legal gate (blocker):** no kid-preference column, route or picker until legal sign-off.
10. **Quiet Mode (high):** must never emit `SENSORY_OVERLOAD_DETECTED`.
11. **Child-mode gate (blocker):**
    - `CHILD_MODE_ALLOWED_ROUTES` in `server/security/childModeGate.ts` fails closed.
    - A route added to it must be child-safe. Caregiver settings writes, logout, signup and password reset must never be allowlisted.
    - Any PIN-protected action must check the PIN on the server.
12. **Secrets and logs (high):**
    - Never serialize `token`, `tokenHash`, `password_hash`, PINs or session ids.
    - List queries select explicit columns, not `select *`.
    - Logs must not contain PII or request bodies with PII.
13. **Rate limits (high):**
    - Auth, PIN, OTP and invite limiters need Redis outside tests and fail closed (503), never open.
    - Successful PIN checks are refunded (`refundSuccessfulRequests`).
14. **Storage parity (high):** a new storage method is implemented in both `DatabaseStorage` and `MemoryStorage`, and in the `storage/types.ts` interface.
15. **Migrations (high):**
    - Use the next free number (currently 070 and up).
    - Use `IF NOT EXISTS` / `IF EXISTS`.
    - Never add `NOT NULL` to existing rows without a default.
    - Update `shared/schema.ts` to match.
    - Destructive operations (dropping or nulling columns) need explicit approval in the PR description.
16. **Transport and cookies (medium):** don't weaken the boot checks for `PUBLIC_APP_URL` / `COOKIE_SECURE`, and don't add insecure fallbacks.

## Definition of done (test-reviewer)
- Every fix and security change has a **negative test** that fails on the old code.
- Every new database path has a **system test** in `test/system/`. These run under Gate V: `npm run verify:prodlike`, which needs Docker.
- UI flows have **Playwright** coverage in `test/synthetics/e2e/` (`npm run test:synthetics`). That suite runs in Chromium only today; WebKit coverage is a target, not yet available.
- Unit tests use Vitest: `npx vitest run <files>`.

## Guard commands (static, read-only; safe for reviewers to run)
| Changed paths match | Command |
|---|---|
| `shared/learn-and-play/**`, `client/src/**/learn-and-play/**`, `server/**/playtime*`, `server/**/learnAndPlay*` | `npm run check:playtime-blm` · `npm run check:playtime-theme-consistency` · `npm run check:playtime-kid-gate` · `npm run check:lap-mock-imports` |
| `**/play-comm/**`, `server/routes/registerPlayCommRoutes.ts` | `npm run check:play-comm-banned-fields` |
| `shared/behavior/**`, `server/routes/registerBehavior*` | `npm run check:behavior-recs-sot` · `npm run check:instructional-decision-boundary` · `npm run check:no-interaction-tolerance-policies` · `npm run check:no-cognitive-constructs` |
| `shared/instructional*/**`, `shared/behavior/engine/**` | `npm run check:instructional-strategies` |
| `shared/assessment/**`, `server/**/assessment*` | `npm run check:assessment-blm` |
| `auth-service/**`, `server/auth*` | `npm run auth:isolation` |
| `mlplatform/**`, `shared/**/ml*` | `npm run check:ml-target-labels` |
| `observability/**`, `alertmanager*` | `npm run check:alertmanager-receiver` |

**Do not run in review:**
- Anything needing Docker or a database: `verify:prodlike`, `privilege-guard`, `ci-*-grants.sh`, `test:system`.
- `check:instructional-all` and `check:engine-inventory`, because they regenerate files.
