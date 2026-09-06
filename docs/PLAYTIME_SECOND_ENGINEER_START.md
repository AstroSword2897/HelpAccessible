# Second engineer start (Playtime)

If the primary is out, do **only** this — not a full plan reread.

## Day 0 (30 min)

1. Read BLM walls in the Playtime plan + **Do not touch**. Confirm [`.github/CODEOWNERS`](../.github/CODEOWNERS) exists.
2. Run:

```bash
npx vitest run shared/learn-and-play/resolveLapTheme.test.ts \
  shared/learn-and-play/scoringIsolation.test.ts \
  shared/learn-and-play/themeRegistry.test.ts
```

3. Confirm branch: no edits under `shared/behavior/engine/`.
4. Read [`docs/PLAYTIME_STATUS.md`](./PLAYTIME_STATUS.md).

## Unblock P0 (order)

| If stuck on… | Do this next |
|--------------|--------------|
| Types / `"default"` theme | Finish P0.1 Exit list |
| DB / storage | P0.2 caregiver-only 063 — **no** kid column |
| API | P0.3 GET + PUT only |
| Client flash / missions | P0.4 loading table + pin theme mid-activity |
| Legal / kid UI | Do **not** invent 064. Ping chase owner. Ship caregiver path. |

## Commands that matter

```bash
npx vitest run shared/learn-and-play/
npx vitest run server/routes/registerLearnAndPlayRoutes.theme.test.ts
# with DATABASE_URL: storage parity including lap theme prefs
```

## Do not start

- Contractor art polish beyond placeholders, kid picker, Pixi/Three, behavior pipeline changes, full golden screenshot matrix.
