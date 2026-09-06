# CI / DB verification note (2026-09-06)

## Local (executed this session)

- Target: `postgres://auxel:***@localhost:55432/auxel_migrate` (Docker `auxel_ci_test`)
- Steps: `drizzle-kit push --force` → apply all `migrations/*.sql` (skip `*_down.sql`) → **064 up → down → up**
- Seed count after final up: **72** provisional `rasch_pcm` rows
- `npm run check:assessment-parity` with `DATABASE_URL` set: **0 defects**
- Result: **064_VERIFY=PASS**

## Empty DB note

- Bare `auxel_ci` without prior migrations: 064 alone fails (`schema "assessment" does not exist`) — expected; CI applies baseline first.
- Hardened `064_…_down.sql` to skip DELETE when `item_bank` missing.

## GitHub Actions

- `gh` not authenticated in this environment — PR checks after push are the independent CI evidence.

## Human gates

Remain **NOT_VERIFIED** (streak, GATE_VERDICT, measured validation).
