# B3: Migrations as a release job

**Status:** Ticket doc (2026-10-16). Plan Block B task 3. Tier A (record integrity).

## 1. Problem

- The app image holds only `dist/`, `node_modules` and `package.json` (`Dockerfile`). Migrations are run
  by hand from a checkout (`docs/OPERATIONS.md:53`), and no pipeline step runs them, so a deploy can start
  a new app version against an old schema.
- `scripts/migrate.sh` already takes a lock, keeps a ledger with checksums and refuses edited history. But
  against a database migrated by hand that was never baselined, it finds no ledger, creates one and
  **replays every migration from 001 onto live data**. Some migrations change data (e.g. 058, 074), so
  replaying them is unsafe (`migrations/README.md`).

## 2. Intended behaviour

`scripts/release-migrate.sh` is the release job. It runs before the new app version, from an image built
from the same commit:

1. Requires `DATABASE_URL`.
2. **Refuses an unbaselined database:** no ledger (`public.schema_migrations`) but app tables present →
   exit 3 with the baseline instructions. It never replays.
3. **Refuses an empty database:** no ledger and no app tables → exit 3, "bootstrap first" (`db:push`,
   then `db:migrate` once by hand). A first deploy is a deliberate step, not an accident.
4. Applies pending migrations with `scripts/migrate.sh`. That script's lock, ledger and checksum checks
   apply: a changed applied file fails the job (drift).
5. Checks `--status` afterwards. Any pending migration fails the job.
6. Prints one JSON line: `{"event_type":"migrations_release","applied":N,"pending":0,"version":"..."}`.
   This is what the plan's `migrations.pending` metric reads.

Delivery:
- **Image:** a `migrate` stage in the `Dockerfile` (`docker build --target migrate`) holding only
  `migrations/`, the two scripts and `psql`, running as a non-root user. Same commit as the app image.
- **Compose:** a `migrate` service (profile `app`); `app` starts only after it completes successfully.
- **CI:** the script's tests run against Postgres; the `migrate` image builds in CI.

## 3. Governance

- No change to any migration or to `migrate.sh` behaviour. The job adds refusals in front of it.
- Exit codes: 0 ok; 1 a migration failed or drift; 2 usage; 3 refused (needs a person).

## 4. Tests (red first, `scripts/release-migrate.test.sh`, real Postgres)

1. Ledger present, files pending → applies them, status shows none pending, JSON line printed, exit 0.
2. Nothing pending → applied 0, exit 0.
3. Tables present, no ledger → exit 3, nothing applied, no ledger created.
4. Empty database → exit 3, no ledger created.
5. An applied file edited → exit 1 (drift), nothing applied.
6. No `DATABASE_URL` → exit 2.

## 5. Not verified locally

The Docker daemon is down on this machine, so the image stage and the compose wiring are checked only by
CI. The job's logic is in the script and is tested locally.
