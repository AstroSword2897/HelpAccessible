# AUTHZ-1 (plan item 1.7a): authorization for indirect identifiers, and child-mode safety routes

**Status:** Ticket doc (2026-10-17). **Tier A** (authorization, child data, crisis).
**Plan:** V1 plan item 1.7a and remediation register R.11 P0 ("authorization may miss indirect resources"). `v1_intel` §3:
hiding a feature in the client never substitutes for backend authorization.

## 1. Scope: every V1 route that takes an indirect identifier

| Identifier | Routes | How access is checked today (code reading) |
|---|---|---|
| Crisis event id | `POST /api/crisis/events/:id/{acknowledge,escalate,resolve,viewed}` | Event, then child, then `assertOwnsChild` (caregiver) or `assertTherapistAccessToChild` (therapist) |
| Review-queue item id | `POST /api/instructional/review-queue/:id/decide` | Item, then child, then `assertOwnsChild` |
| Therapist invite id or token | `DELETE /api/therapist/invites/:inviteId`, `POST /api/therapist/invites/accept` | `invite.caregiverId === session`; accept by token |
| Pronunciation override id | `DELETE /api/voice/pronunciation-overrides/:id` | Child from the query, `assertOwnsChild`, then delete scoped by id **and** child |
| Care-plan item id (body) | `POST /api/behavior/interventions/complete` (`carePlanItemId`) | Existing test: another child's item gets 403 |
| Child id (path) | `GET /api/therapist/children/:childId/{summary,trends,sessions,adherence,export}` | Therapist link check |

Off in V1 and out of scope here: play-comm message ids (Learn & Play off; 3.10 gates them) and the test-inbox id (non-production).

## 2. Findings to confirm by test
- **F-1 (suspected, high):** the child tablet sends a safety signal (a "not safe" or "help" tile) to `POST /api/crisis/child-signal` (`ChildTablet.tsx`, `use-child-safety-signal.ts`). The route is **not** on the child-mode allowlist (`server/security/childModeGate.ts`). A locked tablet, the tablet's normal state, would then be refused with `CHILD_MODE_LOCKED`, and the child sees "Could not send alert". Crisis alerts are in V1 (A-1).
- **F-2 (policy, to record):** a linked therapist can acknowledge, escalate and resolve a crisis event (not only view it). The crisis spec (plan 2.5) decides whether that is intended. This ticket pins today's behaviour with a test and flags it.

## 3. Intended behaviour
1. For every identifier in §1: another family's id → refused with no data and no side effect. A sibling's id from a child-mode session → refused. A therapist write where only reads are allowed → refused. The id of a deleted account's resource → 404.
2. **Child mode:** the tablet can raise the safety signal for its **pinned child only**. It can never acknowledge, escalate, resolve or mark crisis events viewed: those stay caregiver or therapist actions.
3. Route checks stay where they are (defence in depth). A shared resolver is added only if the tests show repeated, error-prone code.

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `server/routes/indirectIdAuthorization.test.ts` (new) | The matrix in §3.1 for each identifier |
| `server/routes/crisisChildSignal.childMode.test.ts` (new) | §3.2 with a real session and the child-mode gate |
| `server/security/childModeGate.ts` | Allowlists `POST /api/crisis/child-signal` if F-1 is confirmed; the handler already checks ownership, and the gate's pinned-child check applies |

## 5. Tests (red first)
1. Child mode, pinned child: safety signal → 201 and a crisis event exists (red if F-1 holds).
2. Child mode, the sibling's id in the body → refused, and no event.
3. Child mode → acknowledge, resolve and viewed are refused (`CHILD_MODE_LOCKED`).
4. The §3.1 matrix per identifier.

## 6. Evidence (2026-10-17, L1 local)

| Finding or row | Result | Test | Mutation |
|---|---|---|---|
| **F-1 confirmed, fixed:** the child's safety signal was refused on a locked tablet (`CHILD_MODE_LOCKED`) | Allowlisted; the handler defaults to and is limited to the pinned child | `server/routes/crisisChildSignal.childMode.test.ts`, 4 tests (red on `dev`: 403; green after) | Removing `assertChildModeChild` lets the sibling signal through and fails |
| Child mode cannot acknowledge, escalate, resolve or mark events viewed | Confirmed safe | same file | — |
| Crisis events, another family | Confirmed safe (403/404, status unchanged) | `server/routes/indirectIdAuthorization.test.ts` | Removing the transition ownership check fails 2 tests |
| Review-queue items, therapist invites, pronunciation overrides, therapist child routes | Confirmed safe | same file | Removing the invite-owner check or the override child scoping each fails a test |
| A deleted family's crisis event id | 404 | same file | — |
| **F-2 (policy):** a linked therapist can acknowledge a crisis event | Pinned as today's behaviour; the crisis spec (plan 2.5) decides | same file | — |

**Suites:** the full unit suite fails only on the 3 Talk tests already failing on `dev`; 166 crisis, child-mode and security tests pass; ESLint reports nothing new.

### Defect sweep of the locked tablet (2026-10-17; implement first, then verify)
Method:
- every API call reachable from `ChildTablet.tsx` (literal URLs and `api.*.path`), checked against the child-mode allowlist;
- then a live probe with a real session locked to child A, calling each allowlisted route with sibling B's id.

| # | Finding | Severity | Fix | Verified |
|---|---|---|---|---|
| F-3 | Voice telemetry from a locked tablet was refused (403) and dropped by the queue, so speech failures on locked tablets never reached monitoring | Medium (Talk reliability is unobservable) | `POST /api/voice-analytics/event` allowlisted; consent still checked in the handler | Unit suite |
| F-4 | The tablet offered the caregiver's "save pronunciation" panel to the child; on a locked tablet it failed with `CHILD_MODE_LOCKED` | Low-Medium (a child sees an adult control that errors) | Not offered while the tablet is locked | Typecheck; Talk tests unchanged |
| F-5 | Learn-ladder and latency candidates (`POST /api/instructional/candidates`) fail silently on a locked tablet | Low; **Learn is off in V1** (A-2) | Recorded, not changed | — |
| **F-6** | **A locked tablet could read a sibling's profile, adaptive state, prompts and screen-time status, and write tablet events, session logs and ABC behaviour events into the sibling's record.** Also, a request naming no child resolved to the caregiver's **first** child, which may be the sibling | **High** (sibling isolation, record integrity; same class as VERIFY-1) | One rule in `childModeGate`: reads naming another child are pinned to the locked child (so the tablet's own child id corrects itself and Talk keeps working); writes naming another child are refused; the safety signal is pinned so it always goes through; a sibling id in the path is refused. The default child in child mode is the pinned child | Live probe: sibling reads return child A's data; sibling writes get 403; pinned-child requests work. Unit suite: only the 3 known Talk failures |

**Behaviour change, recorded:** two Playtime tests expected a 403 for a *read* naming a sibling, while the child-view test expected the read pinned. The single rule pins reads. Both tests now assert that no sibling data is returned. Write refusals are unchanged.

**Shared resolver:** not added. Every identifier route already resolves to the child and checks ownership, and the tests pin each one. A shared module would only move working code (`v1_intel` §14.2, no unnecessary rewrites).
