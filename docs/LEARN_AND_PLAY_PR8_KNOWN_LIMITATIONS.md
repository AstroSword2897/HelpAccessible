## Known Limitations

1. **In-memory trial storage** — `storageBackend: "memory"`. Trials and mismatch audits reset on process restart and are not multi-replica safe. Persistence is still required for Learn & Play trials (`server/storage/db/learnAndPlay.ts` + SQL migration). Play-comm tables (`048_play_comm.sql`) are separate. **Production default:** Learn & Play APIs and nav are **off** unless `ENABLE_LEARN_AND_PLAY=1` and `VITE_ENABLE_LEARN_AND_PLAY=true`. **My World** = product language for this Playtime / Learn & Play layer.

2. **Mock CCF snapshots are test/fixture only** — `mockSnapshotsForChild` must not be imported from app or server route files (`scripts/mock-import-allowlist.json` paths is empty). Projection uses in-memory trials only (honest empty when none exist). Tablet galaxy ranks still come from skill-assessment scores, not fixtures.

3. **Therapist scoring** — Panel may compute indices client-side from empty trials rather than solely `GET /telemetry`. Migration: therapist UI must consume shared scoring via telemetry API only (follow-up).

4. **Therapist ownership model** — `assertOwnsChild` is caregiver-owner (`child.userId === sessionUserId`). Linked therapists can receive 403 despite role gate allowing `therapist` on telemetry. Security follow-up: Phase-4 therapist-link authorization path.

5. **Retention TBD** — Privacy doc retention window unset; must be set before production traffic.

6. **Analytics** — `trackLapEvent` is DEV console shim; no durable collector.

Reviewers must acknowledge these; they are not “fine print” for later.

---

**Rebase note:** Previous tip `a0a9503` — **DO NOT MERGE** / superseded by rebase onto `feat/lap-07-caregiver`.

**Privacy:** AI consent uses per-child `storageKeyForChild(childId, "ai_consent")` → `auxel_lap_v1:{childId}:ai_consent` (not user-scoped).
