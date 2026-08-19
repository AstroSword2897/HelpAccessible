# Runbook: instructional safety-critical halt

Use `INSTRUCTIONAL_SAFETY_CRITICAL_HALT` when MINIMAL_OVERLOAD or the high-sensory audio-down rule is harming learners.

## Stop the path (no code deploy)

1. Set `INSTRUCTIONAL_SAFETY_CRITICAL_HALT=on` (or `1` / `true`).
2. Restart the API process or otherwise reload env flags.
3. Confirm new overload/sensory candidates return `reason: safety_path_halted` and landscape fallback `ADAPTIVE_DEFAULT`.
4. Talk must remain available. Learner Break/Stop still eligible.
5. Page the registry `owner` for `sensory_reduction`.

## Confirm

- `instructional.safety_critical_halt_active` increments.
- `instructional.safety_critical_applied` stops for new events.
- `GET /api/instructional/decisions?childId=` shows `applied: false` with `safety_path_halted`.

## Do not

- Use a code revert as the first response.
- Suppress crisis/SOS (`child_safety_signal`) with this flag.
