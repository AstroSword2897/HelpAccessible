## Known Limitations

1. **In-memory trial storage** — `storageBackend: "memory"`. Trials and mismatch audits reset on process restart and are not multi-replica safe. Persistence milestone: `server/storage/db/learnAndPlay.ts` + SQL migration (explicit follow-up; not this PR).

2. **Mock CCF snapshots** — Domain/caregiver/therapist UIs still use `mockSnapshotsForChild`. Assessment-driven galaxy ranks on tablet may diverge from mock skill trees. Ownership/API bugs can be masked until live snapshots replace fixtures. **Phase 0:** new imports are CI-blocked via `scripts/ci-no-lap-mock-imports.sh` + `scripts/mock-import-allowlist.json` (six time-boxed paths). Allowlist shrinks in Phase 2.

3. **Therapist scoring** — Panel may compute indices client-side from mocks/empty trials rather than solely `GET /telemetry`. Migration: therapist UI must consume shared scoring via telemetry API only (follow-up).

4. **Therapist ownership model** — `assertOwnsChild` is caregiver-owner (`child.userId === sessionUserId`). Linked therapists can receive 403 despite role gate allowing `therapist` on telemetry. Security follow-up: Phase-4 therapist-link authorization path.

5. **Retention TBD** — Privacy doc retention window unset; must be set before production traffic.

6. **Analytics** — `trackLapEvent` is DEV console shim; no durable collector.

Reviewers must acknowledge these; they are not “fine print” for later.

---

**Rebase note:** Previous tip `a0a9503` — **DO NOT MERGE** / superseded by rebase onto `feat/lap-07-caregiver`.

**Privacy:** AI consent uses per-child `storageKeyForChild(childId, "ai_consent")` → `auxel_lap_v1:{childId}:ai_consent` (not user-scoped).
