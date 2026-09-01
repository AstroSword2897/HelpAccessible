## Known Limitations

1. **In-memory trial storage** — Learn & Play `POST /api/learn-and-play/trials` still uses `storageBackend: "memory"`. Trials and mismatch audits reset on process restart and are not multi-replica safe. A dedicated trials migration (`server/storage/db/learnAndPlay.ts`) is still required. Play-comm messages/plans/events are durable in Postgres (`048_play_comm.sql`). **Production default:** Learn & Play APIs and nav are **off** unless `ENABLE_LEARN_AND_PLAY=1` and `VITE_ENABLE_LEARN_AND_PLAY=true`. **My World** = product language for this Playtime / Learn & Play layer.

2. **Mock CCF snapshots are test/fixture only** — `mockSnapshotsForChild` must not be imported from app or server route files (`scripts/mock-import-allowlist.json` paths is empty). Projection uses in-memory trials only (honest empty when none exist). Tablet galaxy ranks still come from skill-assessment scores, not fixtures.

3. **Therapist scoring** — Panel may compute indices client-side from empty trials rather than solely `GET /telemetry`. Migration: therapist UI must consume shared scoring via telemetry API only (follow-up).

4. **Therapist access rollout** — `assertChildAccess` grants linked therapists **read** on behavior recommendations, crisis list/health, and skill-assessment read paths; writes remain caregiver-only. Many routes (tablet ingest, instructional, ABC log) still use `assertOwnsChild` only. See [`server/security/childAccess.ts`](../server/security/childAccess.ts).

5. **Retention TBD** — Privacy doc retention window unset; live purge requires legal sign-off per [`docs/BEHAVIOR_DATA_RETENTION_GATE.md`](BEHAVIOR_DATA_RETENTION_GATE.md).

6. **Analytics** — `trackLapEvent` is DEV console shim; no durable collector.

7. **Star ledger** — `lap_star_ledger` + `GET /api/learn-and-play/stars` exist; UI may still fall back to localStorage until fully wired.

Reviewers must acknowledge these; they are not “fine print” for later.

---

**Rebase note:** Previous tip `a0a9503` — **DO NOT MERGE** / superseded by rebase onto `feat/lap-07-caregiver`.

**Privacy:** AI consent uses per-child `storageKeyForChild(childId, "ai_consent")` → `auxel_lap_v1:{childId}:ai_consent` (not user-scoped).
