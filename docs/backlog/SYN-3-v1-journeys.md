# SYN-3 The V1 synthetic journeys and the vertical slice (plan 1.3, R.12 move 3)

Tier B (journeys); the three defects they found were Tier A fixes. Built in the V1 batch (2026-10-20/21).

## Intended behaviour
Ten catalog journeys in `test/synthetics/catalog/`, actions in `test/synthetics/actions/v1Journeys.ts`:

| Journey | Persona | What it proves |
|---|---|---|
| `care_plan_apply` | returning | ABC entries → suggestions → Add to care plan → care-plan items stored |
| `intervention_complete` | returning | Done on a suggestion → it goes on its completion cooldown |
| `crisis_sos` | power_user | Child taps Mental Health → Who & subjects → Not safe → caregiver banner (emergency line) → Acknowledge → resolve; never emailed (1.3c) |
| `delete_account` | disposable | Account → Delete my account → signing in is refused |
| `therapist.readonly` | therapist | Linked therapist sees the child's summary; an ABC write and an alert acknowledgement are refused (403, caregiver-only message) |
| `signup` | fresh_signup | Sign up → onboarding → account deleted again (no leftovers) |
| `reset_password` | disposable | Forgot password → code by email → new password → sign in; the old password is refused |
| `voice_enrollment` | returning | **BLOCKED** without a voice service (the recorder step is not automated) |
| `assessment_submit` | returning | Six domains answered → results → assessment stored |
| `vertical_slice` | returning | Sign in, log events, get suggestions, add, mark one done; the suggestions keep their ids and order apart from the one done (on cooldown); no other family's child answers |

Rules: steps use the UI a person uses; the API only seeds data and checks results. Missing mail, voice or a flag is
BLOCKED, never PASS.

## Defects the journeys found (all fixed here, each with a test that fails without the fix)
| # | What was wrong | Severity | Fix and proof |
|---|---|---|---|
| J-1 | On Postgres, a linked therapist's summary of **any child with a care plan** answered 500: `review_date` (a timestamp) reached the response schema as a Date where it expects `YYYY-MM-DD`. In-memory storage never showed it | High: therapist access to every child with a plan was broken | `server/registerPhase4Routes.ts` formats it; `test/system/therapist-summary.system.test.ts` (fails without the fix) |
| J-2 | The therapist dashboard chose its child once, at the first render; on a fresh page load the children arrive later, so it stayed empty | Medium | Selection derived from the loaded children; `TherapistDashboard.test.tsx` (both cases fail without the fix) |
| J-3 | With Learn & Play off (V1), a child on a locked tablet reaching a `/play` link (old bookmark or shortcut) saw developer text and **no way back to Talk** | Medium: a dead end for communication (Talk invariant) | The `play` variant says "Games are not on right now" and links to Talk; `LearnAndPlayUnavailable.test.tsx`; `release.v1_exclusions` now follows the link back to Talk |

Not fixed (recorded for the owner):
- **J-4 (Low):** a synthetic household's banner reads "Email: sending…" although its emails are suppressed (never
  sent: checked against the mail catcher). Only synthetic accounts see it.
- **J-5 (Low):** a therapist's sidebar shows caregiver links (Launch Tablet, Configuration, Test Inbox). The server
  refuses the actions (1.7a); the UI is only confusing.
- Test fixes in existing journeys: `learn_and_play` matched "Learn & Play" inside "Learn & Play is not available"
  (now exact); `release.v1_exclusions` expected `/play` to redirect, which 3.10 (G-2) changed.

## Evidence (local L1, against the integrated app on Postgres + Redis, Learn & Play off)
Full catalog, 39 journeys: **35 PASS, 4 BLOCKED, 0 FAIL**. BLOCKED: `play_comm` and `tablet_playtime` (Learn & Play
off), `tablet_pronunciation` and `voice_enrollment` (no voice service). Mail: the local SMTP catcher
(`SYNTHETICS_OTP_SOURCE=smtp-sink:<dir>`); 6 crisis emails suppressed for synthetic households, 0 sent.

## Not verified
Hosted CI and staging runs (plan 3.9); RAG source annotations in the vertical slice (the RAG flag is off in V1 until
§7.7 passes); the voice wizard; production-mode signed-pairs behaviour (the local app is not production, so unsigned
rules show as drafts).
