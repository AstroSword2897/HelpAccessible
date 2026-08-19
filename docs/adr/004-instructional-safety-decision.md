# ADR 004: Instructional safety decision

**Status:** Accepted  
**Date:** 2026-08-17  
**Deciders:** Architecture / Product  

## Context

Adaptive policies and behavior interventions could apply landscape and caregiver-looking recommendations without a shared permission check. ML, if added later, would inherit that apply path.

## Decision

1. Engines emit **candidates**. `evaluate()` is the only permission check. `commit()` is the only writer of `applied: true`, UI apply, and `instructional_decisions`.
2. ML may only enter as `{ source: "ml", mlTargetLabel }` behind the same gate. Banned inner-state labels are ineligible forever.
3. Do **not** name the permission log `adaptation_events`. Existing `adaptive_events` is a raw fact log.
4. Crisis/SOS stay outside `evaluate`. Halt flags must not suppress `child_safety_signal`.

## Consequences

- Auto-landscape and auto-progression stay off until a consented pilot plus registry approval.
- Safety-critical overload/sensory apply only when `actionId` is in `SAFETY_CRITICAL_ACTION_IDS`.
- School/FERPA deployments are forbidden until a named legal review is dated in [INSTRUCTIONAL_SAFETY_DATA.md](../INSTRUCTIONAL_SAFETY_DATA.md).
