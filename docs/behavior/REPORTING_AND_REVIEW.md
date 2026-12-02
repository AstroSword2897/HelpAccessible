# Reporting definitions, applied settings, and therapist review (consolidation package 5)

Status: proposed with PR "feedback consolidation 5/6". Builds on ADR-019 (#282) and package 4 (#285). Review findings
F-05 (metrics lack one contract), F-06 (assessment recommendation vs applied setting) and F-08 (no professional
feedback channel; owner decision 2026-11-22: build it here).

## 1. Intended behaviour

### 1.1 One definition per metric (F-05)

`shared/metrics/metricDefinitions.ts` defines each caregiver/clinician metric once:

| Field | Meaning |
|---|---|
| `label` | The name every page uses |
| `counts` | `events`, `episodes` (one calm break = one enter, never enter + exit), or `completions` (a Done is an attempt, not a result) |
| `source` | `child_tablet`, `caregiver_logged`, or `system` |
| `kind` | `descriptive` or `inference`; every metric here is descriptive |
| `inclusion` | Which records count |
| `missingData` | What a missing record means: always "not recorded", never "did not happen" |

Pages state the **source and the time window** next to each number with one component (`MetricSource`). Where the
same metric appears on two pages, both use the same selector:

- **Talk uses**: the communication daily counts (the SQL aggregate). Progress used it already; the Visit Packet counted
  communication rows among its last 60 log entries, with no window. It now shows Talk uses over the last 28 days from
  the same counts.
  The packet also showed a second tap count ("Tablet comm. taps", the BLM pattern window over `tablet_events`); it is
  removed, so the page has one Talk number. Its lesson count is labelled "in the latest 60 log entries", which is what it
  covers.
- **Hard moments**, **calm breaks**, **support requests**: unchanged numbers on Progress, now labelled from the
  definitions.
- **Ideas done / suggested (28 days)** on the therapist dashboard: labelled as completions over suggestions, "a Done
  is an attempt, not a result".

Daily counts are bucketed by **UTC day** on the server, so window sums count UTC days too (comparing them with local
days dropped a west-of-UTC caregiver's evening taps; review of package 5).

The pages stay separate (Progress, Visit Packet, Therapist dashboard serve different readers); only definitions and
selectors are shared.

### 1.2 Recommended vs applied tablet complexity (F-06)

Three values, shown together wherever the assessment's complexity appears (Configuration, Skill assessment results,
Visit Packet, Overview "Needs review"):

- **Assessment recommends**: `assessment.recommendedComplexity`;
- **Tablet uses**: `profile.complexityLevel`;
- **Status**: *Applied* (equal), *Applying…* (the update is in flight), *Not applied* (they differ; offers "Apply").

Configuration no longer labels the recommended level "(used by the tablet)": if the profile update fails after the
assessment saves, the page now says *Not applied* instead of implying it worked. One assessment record and one profile
setting remain the authorities; nothing is copied between them except by the caregiver's Apply.

### 1.3 Therapist review channel (F-08)

A linked therapist can send the caregiver a structured review; the caregiver decides. The therapist never edits the
care plan, settings or logs.

| Step | Who | What is recorded |
|---|---|---|
| Review requested (optional) | Caregiver | "Ask your therapist" on a *Needs review* item: the idea and plan item, no free text |
| Reviewed | Therapist | A finding (*No concern*, *Concern*, *Suggested change*), an optional note (≤ 1000 chars), optionally the idea and plan item; answers an open request or stands alone |
| Caregiver decision | Caregiver | *Agree*, *Not now*, or *Let's discuss* |

- Reviews awaiting the caregiver's decision appear in Overview's *Needs review*; open requests show "Waiting for your
  therapist".
- The therapist dashboard lists open requests and past reviews (with the caregiver's decision) and has the review
  form.
- A later decision replaces an earlier one (for example *Let's discuss*, then *Agree* after talking). At most one
  open request per child and topic (a partial unique index; a simultaneous second tap gets the same request).
- A decision is a record only. "Agree" does not change the plan: the caregiver makes any change themselves.
- Reviews are never read by the BLM, crisis or rule effectiveness (the isolation test covers them).

## 2. Governance

- ADR-019 non-negotiables: "A therapist's review does not silently change caregiver-owned settings or plans"; "A
  caregiver's report is not clinical validation". Tests assert both.
- Access: therapist routes require an active, unexpired link (`assertTherapistAccessToChild`); caregiver routes
  require owning the child. A therapist cannot decide; a caregiver cannot write a review.
- Data: `therapist_reviews` (migration 088) is child data, listed in `CHILD_ID_TABLES`. The therapist's note is the
  only free text; caregivers enter none.
- No walled files change; no rule-set bump.
- **Copy needing owner approval:** finding labels (*No concern*, *Concern*, *Suggested change*) and decision labels
  (*Agree*, *Not now*, *Let's discuss*). They live in one module so a change is one edit.

## 3. Responsibilities

| Unit | Owns |
|---|---|
| `shared/metrics/metricDefinitions.ts` | Metric definitions and the shared selectors |
| `client/src/components/metrics/MetricSource.tsx` | "Source · window · what it counts" line |
| `client/src/lib/assessmentApplication.ts`, `components/assessment/AppliedSetting.tsx` | Recommended / applied / status |
| `shared/behavior/therapistReviewContract.ts` | Review schemas and labels |
| `migrations/088_therapist_reviews.sql`, `shared/schema.ts`, `server/storage/{db,memory}/therapistReviews.ts` | Storage |
| `server/routes/registerTherapistReviewRoutes.ts` | Caregiver and therapist review routes |
| `client/src/components/review/*`, `hooks/use-therapist-reviews.ts` | Review UI on Overview and the therapist dashboard |

## 4. Tests

- Definitions: every metric has every field; calm breaks count episodes; ideas done count completions.
- Selectors: Talk uses over a window from daily counts; the Visit Packet shows the same number Progress computes from
  the same counts.
- Applied setting: applied / applying / not applied. Status is derived from the saved profile, so after a failed
  update every page reads *Not applied* (component test); the Visit Packet shows all three values.
- Reviews: request, review (answering a request and standalone), decision; caregiver and therapist permissions;
  unlinked or expired therapist refused; decision before review refused (409); **care plan and profile unchanged** by a
  review and by every decision; isolation from BLM modules.

## 5. Known limits

- "Caregiver informed" is not stored separately: a review is shown on Overview until the caregiver decides.
- Reviews are not emailed; the therapist and caregiver see them in the app.
