# Runbook: instructional pilot halt

Use `INSTRUCTIONAL_PILOT_HALT` to stop non-allowlist instructional auto-apply for a consented cohort.

## Stop auto-landscape / auto-progression

1. Set `INSTRUCTIONAL_PILOT_HALT=on`.
2. Restart / reload flags.
3. Confirm FOCUSED_LEARNING / STRUCTURED_AAC / SET_SINGLE_FOCUS candidates return `halt_active`.
4. Allowlisted overload/sensory still apply unless `INSTRUCTIONAL_SAFETY_CRITICAL_HALT` is also on.
5. Break/Stop remain eligible.

## Staging drill

Flip both halt flags independently in staging and record:

- Talk still in `visibleModes`
- `maxSimultaneousChoices >= choiceLimitCap`
- Break/Stop not followed by `PROMPT_COMPLETED correct: false` on the same item
