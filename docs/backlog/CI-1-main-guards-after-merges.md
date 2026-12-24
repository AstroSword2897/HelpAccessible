# CI-1: main is red after the 2026-12-23 merges

GitHub CI on main (f223fdd0) fails `check-and-test`, and the local full run fails the same two guard tests. Each PR
passed on its own; the failures come from the order the PRs were merged in. No app behaviour changes here.

## 1. Logging guard (F-5, #328) vs the PIN reset route (PIN-1, #338)
- **The defect:** `server/routes/registerParentalPinResetRoutes.ts` logs three failures with `console.warn` or
  `console.error`. F-5 requires the structured logger, and its guard allows 0 console calls in that file. The
  mail-failure log also carries the masked address, and F-5 says server logs carry no email addresses.
- **Fix:** the three calls use `logger`, following the password-reset logs in `registerAuthRoutes.ts`:
  - `event_type` is one of `parental_pin_reset_mail_failed`, `parental_pin_reset_forgot_failed` or
    `parental_pin_reset_failed`;
  - the payload holds the user id, the provider and failure reason, or the error message;
  - the address is not logged. The caregiver still sees the masked address in the response (`sentTo`).
- **Test:** the mail-failure test also asserts the structured warning, its reason, and no `@` anywhere in it.

## 2. V1 registry check (AVAS-1, #331) vs amendments A-20 to A-27 (#323) and the `uiRefresh` flag (#322)
Every amendment must be claimed by an entry or listed in `amendmentsWithoutEntry` with a reason. Every flag must be
owned by one entry. Nothing below changes a recorded decision.

| Item | Recorded as | Why |
|---|---|---|
| A-21 (still excluded: ASR, Sequential RL, advanced data pipeline) | claimed by `sequential-rl` and `advanced-data-pipeline` | Both entries are already `excluded`. ASR has no entry |
| A-23 (Talk stays isolated, extends A-4) | claimed by `talk` | The entry already holds A-4 and the never-waits, offline and independence tests |
| A-25 (turn-on rule) | claimed by `release-control` | Flags and the manifest are release control's |
| A-20 (V1 scope grows) | `amendmentsWithoutEntry`, reason says it is waiting on the owner | The registry still records `playtime-learn` as excluded, and NLU has no entry. How to record them is the owner's open scope question, so no entry claims A-20 yet |
| A-22 (NLU's role) | `amendmentsWithoutEntry` | NLU has no entry yet; it comes with the A-20 decision |
| A-24 (each module isolated) | `amendmentsWithoutEntry` | Architecture rule for every module, not a feature |
| A-26 (the specification wins over the backlog) | `amendmentsWithoutEntry` | Precedence between documents, not a feature |
| A-27 (branching) | `amendmentsWithoutEntry` | Branch and merge process, not a feature (as §16) |
| `uiRefresh` flag | new entry `ui-refresh`, `release_flag` | An `always_on` entry can't own a flag. The entry lists the #322 files and tests behind the flag, which is off for V1.0 |

## Checks
- `scripts/v1-registry.test.ts` and `server/serverLogging.guard.test.ts` pass (both fail on main now).
- The forgot-PIN route tests pass, including the new log assertion. That assertion fails before the logging change.
- Full unit and system run on a fresh test database.

## Added 2026-12-23: the cognitive-construct-name check after #339
- **What fails:** `scripts/ci-no-cognitive-construct-names.sh` (CI job `instructional-safety`, step "Instructional-safety invariants"), red on main since #339 merged.
- **Why:** AV-01 tests that a stored v1 adaptive state, which still uses the old processing-speed field name, is migrated before reducing (ADP-REQ-25). The test builds such a state, and the AV-01 doc row names the field. The check already exempts the migration code itself (`compat/v1State.ts`) for the same reason.
- **Fix:** exempt exactly those three files: `test/verification/adaptive/cases.ts`, `test/verification/adaptive/av01.transitions.test.ts`, `docs/verification/AV-01-adaptive-state.md`. The name stays forbidden everywhere else.
- **Proof:** the check fails before and passes after. A new use of the name in any other file still fails it (checked by adding one temporarily).
