# Requirements template

Copy this to `requirements/<feature-slug>.md` (e.g. `requirements/aac-caregiver-prompt.md`) in the same PR that builds the feature. Or paste the `## Requirements` list into the PR description.

The evidence audit traces **every line** under `## Requirements` to three things: the implementation (`file:line`), a test that would fail if the requirement broke, and an observed passing result on the PR's head commit. You can run it locally with `/bc-dev-workflow:evidence-audit`, or on GitHub by adding the `evidence-audit` label to the PR. A requirement that no test can fail on can never be VERIFIED, so write each one as a checkable claim.

## Rules for writing requirements
1. **One claim per line.** "Can create and edit" is two requirements.
2. **Name the actor, the action, the resource and the expected result,** including the HTTP status for API behaviour.
3. **Every route that takes a `childId` needs a cross-family line.** Another family's caregiver gets 403, and nothing is written.
4. **Anything a child can reach needs a child-mode line.** Say whether the route is in `CHILD_MODE_ALLOWED_ROUTES`. Caregiver writes must return 403 `CHILD_MODE_LOCKED`.
5. **Every new storage path needs a persistence line.** Proven by a system test in `test/system/` (Gate V), not by `MemoryStorage` alone.
6. **Name the hard rules from `.claude/review-rules.md` that the feature touches,** e.g. "Talk stays reachable", "no behavior data in Playtime", "no banned copy words".
7. **UI flows name the Playwright spec** that covers them. Today the only Playwright suite is `test/synthetics/e2e/` (`npm run test:synthetics`), and it runs in Chromium only. A WebKit project still has to be added before "Chromium and WebKit" can be VERIFIED.
8. **Put anything that needs a person** (clinician sign-off, legal gate, VoiceOver/TalkBack pass) under `## Manual checks`. The audit reports these as UNVERIFIED until someone records the result.

---

# Feature: AAC caregiver prompt

**Branch:** `feat/aac-caregiver-prompt` · **Risk:** High (new child-scoped route, new table, child-mode surface)

## Requirements
### Behaviour
- R1: A signed-in caregiver can create a prompt (`POST /api/aac/prompts` with `{ childId, text, tileIds }`) for their own child. The response is 201 and returns the prompt with its id.
- R2: The created prompt's `childId` equals the requested child, and it is returned by `GET /api/aac/prompts?childId=<id>` for that child only.
- R3: The caregiver can edit the prompt's `text` and `tileIds` (`PATCH /api/aac/prompts/:id`). The response is 200, and later reads return the new values.

### Authorization and child mode
- R4: Without a session, every prompt route returns 401 and writes nothing.
- R5: A caregiver from another family gets 403 on GET, PATCH and DELETE for a prompt that isn't theirs, and the stored prompt is unchanged.
- R6: In child mode, the tablet can read prompts for the pinned child only (`GET` is allowlisted). `POST`, `PATCH` and `DELETE` return 403 `CHILD_MODE_LOCKED`.
- R7: In child mode, a `childId` query parameter that differs from the session's pinned child is ignored or rejected. It never returns another child's prompts.

### Validation
- R8: `text` is 1–200 characters and `tileIds` has 1–12 known tile ids. Anything else returns 400 with a field error, and nothing is written.
- R9: Unknown body fields are rejected or stripped. They are never persisted (mass assignment).

### Persistence
- R10: Prompts persist in Postgres. Migration `0NN_aac_prompts.sql` uses `IF NOT EXISTS`, and `shared/schema.ts` matches it.
- R11: `DatabaseStorage` and `MemoryStorage` both implement the new storage methods with the same behaviour.

### Repo hard rules
- R12: Talk stays reachable on every screen that shows a prompt. No candidate that shows a prompt can make `wouldHideTalk` (`shared/instructional-safety/evaluate.ts`) return true.
- R13: Prompt create and edit events contain no behavior fields, and no banned field names or copy words.
- R14: Prompt text is never written to logs or metrics labels.

### UI
- R15: The caregiver can create and edit a prompt from the AAC settings page. This is covered by `test/synthetics/e2e/aac-caregiver-prompt.spec.ts`.

## Evidence expected per requirement
| Req | Test that must exist | Observed via |
|---|---|---|
| R1–R3, R8–R9 | `server/routes/aacPrompts.test.ts` | CI `check-and-test` |
| R4–R7 | the same file, including a negative test for each route; a child-mode case reusing `server/routes/childModeTestHarness.ts` | CI `check-and-test` |
| R10–R11 | `test/system/aac-prompts.system.test.ts` | CI deep `system-test` or `npm run verify:prodlike` |
| R12–R13 | a case in `shared/instructional-safety/evaluate.test.ts`, plus `npm run check:play-comm-banned-fields` | CI |
| R14 | a log-capture assertion in the route test | CI `check-and-test` |
| R15 | `test/synthetics/e2e/aac-caregiver-prompt.spec.ts` | `npm run test:synthetics` output attached to the PR (Chromium only today) |

## Manual checks
- M1: VoiceOver (iPad) reads the prompt and its tiles in order. Record who checked it, the date and the device.

## Out of scope
- Prompts aren't suggested automatically, and the engine never pushes them to the child's board.
- No sharing of prompts between children.
