# SYN-2 Synthetic personas, the code reader, and throwaway accounts (plan 1.3a, 1.3b, 1.3d)

Tier A for the server parts (they create and delete accounts); Tier B for the runner. Built in the V1 batch (2026-10-20).

## Intended behaviour
**1.3a Personas**
- `therapist`: pool slot `SU-013`, a therapist account linked to the child of pool caregiver `SU-002` through an
  accepted invite row that provisioning creates. Leased like the other pool personas.
- `fresh_signup`: no account and no lease. The runner makes `signup-<24 hex>@synthetic.auxel.test` for one run.
- Provisioning is idempotent: running it twice creates one therapist, one invite and one active link.

**1.3d Throwaway accounts**
- `POST /internal/synthetics/provision` with `{ password, disposable: true }` creates one caregiver with a child and the
  synthetic PIN, at the first free id in `SU-900`–`SU-999`, already leased, and returns `{ publicId, email }`.
- `POST /internal/synthetics/sweep` deletes, through the real account deletion (`deleteAccount`), only:
  disposable accounts whose lease has expired, and `signup-<24 hex>@synthetic.auxel.test` accounts older than an hour.
  It never touches a pool account (`SU-001`–`SU-013`) or any other address.

**1.3b Code reader** (`test/synthetics/actions/readOtp.ts`)
- Reads the newest verification code sent to an address after a given time, from either a local SMTP catcher
  directory (`SYNTHETICS_OTP_SOURCE=smtp-sink:<dir>`) or the app's test inbox (`/api/email/test-inbox`).
- With no source, or the test inbox absent (production) or not configured, the journey reports **BLOCKED**, never PASS.
- `submit_forgot_password` reports BLOCKED when the server says email delivery is not configured (503
  `service_unavailable`) instead of FAIL.

**Scenario guard** (`shared/synthetics/scenario.ts`): the blanket deny becomes conditional on the protections that now exist:
- `delete_account` only for `disposable` and `fresh_signup` (never a pool account);
- `sos` / `crisis` allowed: every synthetic household's crisis alerts are recorded in app and never emailed (1.3c,
  `server/crisisAlerts.ts`);
- `therapist_invite` stays denied.

All `/internal/synthetics/*` routes stay behind `SYNTHETICS_ENABLED` and the shared secret (404 / 401 otherwise).

## Corrections to the plan (evidence)
- **Signup sends no code** (`server/routes/registerAuthRoutes.ts`: signup creates the account; only forgot-password
  sends a code). `signup_otp.yaml` is therefore signup plus onboarding; the code reader serves `reset_password.yaml`.
- **The invite flow cannot run between synthetic accounts** without weakening two guards: synthetic accounts are refused
  invites (`registerPhase4Routes.ts`, 403), and the invite token is a bearer credential sent only by email. Both stay.
  The therapist persona is linked by provisioning; the invite and accept routes keep their system test
  (`test/system/therapist-invite.system.test.ts`).
- **The test inbox cannot receive synthetic mail as it stands**: synthetic addresses use the reserved `.test` domain,
  which the Mailgun receiving route does not get. Staging needs that domain routed to the test inbox, or a catcher.
  **TO CONFIRM: owner / infrastructure.** Until then `reset_password` is BLOCKED on staging.

## Governance
- Plan 1.3a–d; ADR-004 is unaffected (no BLM or gate change). Account deletion is the S3-3 path, unchanged.
- Migration `082_synthetic_personas` widens the persona check (expand-only; has a down file).

## Responsibilities
| File | Owns |
|---|---|
| `shared/synthetics/{scenario,pool,email}.ts` | Personas, the guard, slots, reserved address forms |
| `server/storage/{db,memory}/synthetics.ts` | Pool and disposable provisioning, sweep candidates |
| `server/synthetics/therapistLink.ts` | The therapist's accepted invite and link (through `IStorage`) |
| `server/routes/registerSyntheticRoutes.ts` | Provision (pool or disposable), lease, release, sweep |
| `test/synthetics/runner/lease.ts`, `e2e/catalog.spec.ts` | Leasing per persona and clean-up after each run |
| `test/synthetics/actions/readOtp.ts`, `test/synthetics/support/smtpSink.ts` | The code reader and the local catcher |

## Evidence
See the PR's verification section (route test, migration apply/rollback, journeys run against the local app).
