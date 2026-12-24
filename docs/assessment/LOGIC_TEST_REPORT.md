# Assessment logic test report

## Scope

This report covers software behavior, not clinical validity. The deterministic calculation averages responses within
each domain, maps the result to the existing three assistance settings, and keeps experimental psychometric scoring
behind disabled flags.

## Cases covered by automated tests

| Case                                              | Expected behavior                                              | Test location                                                |
| ------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------ |
| Complete 72-item response set                     | Accepted                                                       | `shared/assessmentSchema.test.ts`                            |
| Missing item                                      | Rejected before scoring                                        | `shared/assessmentSchema.test.ts`                            |
| Duplicate item code                               | Rejected before scoring                                        | `shared/assessmentSchema.test.ts`                            |
| Unknown item code                                 | Rejected before scoring                                        | `shared/assessmentSchema.test.ts`                            |
| Invalid response outside 1–3                      | Rejected by schema                                             | `shared/assessmentSchema.ts`                                 |
| Client forges an assistance level                 | Server recomputes and ignores it                               | `shared/assessment/deterministicScoring.test.ts`             |
| Client domain totals conflict with item responses | Item responses are authoritative                               | `shared/assessment/deterministicScoring.test.ts`             |
| Aggregate-only request                            | Rejected because individual completeness cannot be established | `shared/assessmentSchema.test.ts`                            |
| Save fails                                        | UI keeps answers and does not claim completion                 | `client/src/pages/assessment/SkillAssessment.blank.test.tsx` |
| Caregiver corrects an answer                      | Result screen offers a full retake                             | `client/src/pages/assessment/SkillAssessment.tsx`            |

## Release interpretation

Passing these tests means the implemented calculation behaves consistently and rejects malformed item-level input.
It does not mean the questions or cut points are clinically valid. Those remain `NOT_VERIFIED` in `STATUS.md` and
`GATE_VERDICT.json`.
