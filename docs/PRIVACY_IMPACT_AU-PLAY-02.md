# Privacy Impact checklist: AU-PLAY-02 (caregiver controls and child/caregiver gate)

**Required before slice 1a merges** (execution plan 2026-10-03, Epic 1). Each later slice of this epic that changes the data surface adds a row under "Change log".

## 1. New data surface in slice 1a
| Item | Detail |
|---|---|
| Endpoint | `GET /api/playtime/settings/child-view` (read-only, allowlisted in child mode) |
| Who can call it | A signed-in caregiver for their own child, a linked therapist (read), or a child-mode session, which always gets the child pinned to the session (a `childId` from the client is ignored) |
| Fields returned | `childId`, `allowedWorldIds`, `allowedDomainIds`, `sensoryIntensity`, `reducedMotion`, `soundEnabled`, `requiredSubdomainIds` |
| Fields withheld | `playtimeEnabled`, `sessionDurationMinutes`, `allowedCommunicationModalities`, `updatedAt`, and every caregiver, PIN or parental-control field |
| Enforcement | `playtimeChildViewResponseSchema` is `.strict()` and the handler parses its output through it. `server/routes/playtimeChildView.test.ts` asserts the exact key set |
| PII | None. The values are activity and world identifiers and presentation preferences. The child's name, DOB, avatar and caregiver identity are not included |
| Retention | No new storage. The data is read from the existing `playtime_settings` row |
| Logging | No response body is logged by this route. The new metric `child_mode.blocked_requests_total` carries only `source` and `method` labels: no ids and no paths |

## 2. Access reduced in slice 1a
- `PUT /api/learn-and-play/theme-preference` is removed from the child-mode allowlist. The handler also refuses child mode itself (`assertNotChildMode`) and uses `assertChildAccess(..., "write")`.
- `PATCH /api/playtime/settings` refuses child mode in the handler as well as at the gate.
- Caregiver pages no longer render on a tablet whose child-mode status is loading or failed (`ProtectedRoute`).

## 3. Open decision for the signer
**Should `allowedWorldIds` be in the child view?** The plan lists it. The world-state route merged in #159 deliberately does **not** send the caregiver's full `allowedWorldIds` to the tablet. It exposes a per-location `playable` / `locked-with-progress` / `unavailable` state instead.
- **Keep it:** the tablet can hide disallowed worlds without a second request.
- **Drop it:** the world-state `locationStates` already covers the need, and the child view gets smaller.

Either is a one-line change. Tick one:
- [ ] Keep `allowedWorldIds` in the child view
- [ ] Remove it; the tablet uses world-state `locationStates`

## 4. Commitments for later slices (Epic 3 and beyond)
- Practice-log and setting-context fields follow the same rules: minimal fields, a strict schema, server-stamped values, and no client-supplied child ids in child mode.
- Any new child-mode route needs a row in this file and an entry in `CHILD_MODE_ALLOWED_ROUTES` with a comment.

## 5. Sign-off (Security / Privacy)
| Role | Name | Date | Decision |
|---|---|---|---|
| Security / Privacy | | | |
| Product Owner | | | |

## Change log
| Date | Slice | Change |
|---|---|---|
| 2026-10-03 | 1a | Initial checklist: child-view endpoint, theme-preference lock, ProtectedRoute fail-closed |
