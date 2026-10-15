# Playtime kid preference — legal gate

Child-stated theme preference (`kid_preference`) is **not authorized** until a named legal review is recorded below.

Legal review: _not recorded_.
Chase owner: AstroSword2897 (engineering lead)

Chase cadence: send on W1 Day 0, then ping every 48h during Week 1 (every 5 business days after). W4 unsigned → escalate to product + legal contact's manager. W8 unsigned → P0.5 slips behind P7.

Chase log (eng lead appends; a line here means the action actually happened):
- 2026-09-04 — packet prepared (gate doc + question list) for the retention/FERPA channel.
- 2026-09-05 — Day 0: `[ ] sent` — eng lead must tick this and date it after sending. Not yet confirmed.
- Day 2: `[ ] ping #1 (48h)` — date it here.
- Day 4: `[ ] ping #2 (48h)` — date it here.
- Day 6: `[ ] ping #3 (48h)` — date it here.

A ping is only logged after it happens. An unsigned gate never blocks the Week-1 ship: the caregiver override path is the product, and `scripts/ci-lap-kid-onboarding-gate.sh` keeps the kid path out of the build either way.

## Questions for reviewers (engineering does not answer)

- Does existing verified-parental-consent cover an explicit child theme pick?
- Is `kid_preference` an educational/health record (household vs school)?
- Retention vs append-only audit if a caregiver requests deletion
- Is the consented store a Postgres column, an IA-1 trial, or both — or must we not store kid-stated preference at all?
- School/FERPA still blocked by [`INSTRUCTIONAL_SAFETY_DATA.md`](./INSTRUCTIONAL_SAFETY_DATA.md)

## Engineering rule while unsigned

- No `kid_preference` column (migration 064 must not land)
- No `POST /api/learn-and-play/theme-preference/kid`
- No `InterestOnboardingPicker` on production routes
- `LAP_KID_ONBOARDING` must not be enabled in committed prod configs

## Adjacent, flagged for the same reviewers: world customization (AU-PLAY-05)

AU-PLAY-05 lets a child pick cosmetic presets for their own world (banner colour, pennant colour
and similar). That is a child-stated choice persisted server-side, so it is raised here rather
than assumed to be out of scope — reviewers should decide whether it falls under the same
questions as `kid_preference`.

How it differs from `kid_preference`, which is why it was not treated as blocked:

- It is **decoration only**. It never feeds `resolveLapTheme`, content selection, difficulty, or
  any inference. `kid_preference` is a precedence tier that decides which world a child gets;
  these choices decide nothing but which colour an image is.
- It is a **closed set of preset ids**, never free text, so no child-authored content is stored.
- It is **stored separately** (`playtime_world_customization`), not in `lap_theme_preference`, and
  nothing reads it outside the Playtime scene renderer.
- It is **off by default** and cannot be written at all until a caregiver explicitly enables it
  (`PlaytimeSettings.customizationEnabled`, default `false`), so no child-stated value exists for a
  child whose caregiver has not opted in.
- A caregiver can **erase it** at any time via the Playtime world reset, which deletes the row
  outright (no append-only audit of the choices themselves), answering the deletion question
  this gate raises for `kid_preference`.

If reviewers decide this is in scope after all, the switch to flip is
`DEFAULT_PLAYTIME_SETTINGS.customizationEnabled` plus the two routes in
`server/routes/registerPlaytimeWorldStateRoutes.ts`; nothing else depends on it.
