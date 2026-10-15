# VERIFY-4: assessment AI analysis is off unless explicitly enabled

_Tier A (child data leaving the system). Branch `fix/verify-4-assessment-ai-off` from
`origin/main` @ `a6e4ce5`. Plan: ACTIVE PLAN, Step 1, item 2; `docs/v1_intel` amendment A-8._

## 1. Problem (reproduced 2026-10-10)

`POST /api/assessment/analyze` (`server/routes/registerAssessmentRoutes.ts` ~l.291-325) sends the
caregiver's scale answers and **free-text responses** to `https://api.openai.com`
(`gpt-4o-mini`) whenever `OPENAI_API_KEY` is set.
- Nothing else gates it: no flag, consent check or redaction.
- Free text routinely contains the child's name, health details and school.

**Reproduction:** with the network faked, a key set and free text containing a name, a health
condition and a school, the route made **one request to api.openai.com containing all three
verbatim**.

This conflicts with `docs/v1_intel` §7.6 ("Do not send directly identifying child information to
an external model unless the data flow is explicitly authorized and appropriately protected") and
with the V1 decision A-8.

## 2. Intended behaviour

- A new flag `ASSESSMENT_AI_ANALYSIS`, **off by default in every environment**.
  - `1`/`true`/`yes` turns it on; anything else (unset, empty, invalid) is off.
  - It follows the existing pattern in `server/assessment/flags.ts`.
- The OpenAI call happens **only when the flag is on and `OPENAI_API_KEY` is set**. A key alone
  no longer enables it.
- When off, the route uses the existing deterministic summary
  (`computeSupportLevelFromScaleAnswers`) and makes no outbound request.
- The deterministic summary no longer tells caregivers to "Set OPENAI_API_KEY…", which was a
  developer instruction shown in the caregiver UI. The same applies to the fallback error toast
  in `client/src/pages/assessment/SkillAssessment.tsx`, now "Analysis isn't available right now.
  Please try again."
- Unchanged:
  - the response shape;
  - authorization (`assertChildAccess` write);
  - therapist 403;
  - `aiSummary` persistence;
  - the flag-on behaviour.

## 3. Governance

- **Turning the flag on in any deployed environment** needs a recorded data-governance decision
  (F0.4: purpose, consent, redaction, provider terms, retention). `.env.example` says so.
- **No change** to deterministic scoring, which is what "Apply to profile" uses.

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `isAssessmentAiAnalysisEnabled` (`server/assessment/flags.ts`) | Reads `ASSESSMENT_AI_ANALYSIS`; default off |
| analyze route (`registerAssessmentRoutes.ts`) | Calls the external model only when the flag is on and a key exists; otherwise the deterministic summary |
| `.env.example` | Documents the flag, its default and the governance requirement |

## 5. Tests

`server/routes/registerAssessmentRoutes.aiFlag.test.ts`, with the network faked:
1. a key set and the flag unset → 200, **no** request to api.openai.com, deterministic summary
   returned, no "OPENAI_API_KEY" text in it;
2. a key set and `ASSESSMENT_AI_ANALYSIS=1` → exactly one outbound request (the explicit
   opt-in still works);
3. the flag on with no key → no outbound request, deterministic summary.

`server/assessment/flags.test.ts`: the default is off; only `1`/`true`/`yes` turn it on.

**Mutation:** gate on the key alone (the old condition) → test 1 fails.

## 6. Evidence (2026-10-10, local)

| Check | Result |
|---|---|
| New tests on `a6e4ce5` | **2 failed.** "A key alone sends nothing out" failed on the real defect (the request went to api.openai.com); the flag unit test failed because the function didn't exist. The opt-in and no-key cases passed |
| After the fix | `aiFlag`, `flags` and the existing assessment route tests: **13 passed** |
| Mutation: gate on the key alone (the old condition) | **1 test fails** ("a key alone sends nothing out") |
| Typecheck | exit 0 |
