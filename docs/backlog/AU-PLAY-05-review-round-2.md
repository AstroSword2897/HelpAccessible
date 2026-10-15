# AU-PLAY-05: review round 2 (2026-10-14), PRs #218, #219 and #221

_Tier B. Written on #218 (the bottom of the stack) and merged up. Each item below was a review
comment; for each: valid or not, what changed, and how it was shown to matter._

## #218: customization and reset tests

| Comment | Valid? | What changed |
|---|---|---|
| The reset test only counts a made-up ledger row, so deleting clinical data wouldn't fail it | **Already covered** on this branch | The test posts a real trial through the real endpoint, resets, and checks the trial is still a duplicate and the ledger count is unchanged. Shown: making reset also delete the activity ledger fails it. |
| Refusal tests check status codes, not what was stored | **Partly** (allowlist and unknown-value tests already read storage) | The opt-in test now reads storage; two new tests cover a choice left in place after customization is turned off, and an unknown value arriving after a valid choice (read from the raw stored row, which hides nothing). |
| No test sends the customize request without a session or as another family's caregiver | **Valid** | Both added, each asserting the refusal and that the stored choice is unchanged. |

Shown by mutation (route and storage, restored after each): a write before the opt-in check (5
tests fail), a write before value validation (2), no child-access check (1), reset also deleting
the ledger (1). Removing the session check changes nothing, because `assertChildAccess` also
returns 401 with no session; that guard is redundant by design.

### Second review of #218 (2026-10-14)

| Comment | Valid? | Status |
|---|---|---|
| Editing `073` makes `migrate.sh` reject its changed checksum on a database that already ran main's `073` | **Valid when written; fixed** | `073` is now byte-identical to main's (0 differing lines). The actor foreign key it creates is dropped by a new migration, `076`, which lives in #213 beside the schema change it belongs to. |
| `MY_XP_VALUE` and `total_xp` pass the XP check | **Valid; fixed** | See #219 below; `MY_XP_VALUE` and `XP_VALUE` are now test cases. |
| #218 mixes unrelated work (customization UI, screen-time lock, routine completion) | **Valid as a reading of the diff; fixed by branch hygiene** | #218 had been brought up to date with main, but the PRs under it had not, so its diff against its parent was 94 files. Main is now merged through the whole stack in order. Each PR's diff against its parent branch is its own change: #218 2 files, #219 3, #220 3, #221 4, #222 2, #223 7. (Against `main` the diffs still include the PRs beneath them, as they must while those are open.) |
| Denied-customization tests don't read storage; no test for no session or another family | **Valid; fixed** | See above. |

## #219: reward-mechanics wall

| Comment | Valid? | What changed |
|---|---|---|
| `total_xp` and `MY_XP` pass | **Valid** | An underscore now counts as a word boundary. |
| A comment inside `${...}` in a template literal is scanned as code (`` `${/* no streak */ 1}` `` is flagged) | **Valid; fixed** | The comment stripper now treats a template's `${...}` as code, with nesting and brace depth, and returns to the template at the matching brace. Regex literals are still not recognised (documented in the script). |
| Points, currency and reading a trial's result aren't covered | **Valid** | New rules: `points` (as a word or after a camelCase boundary), `currency` (not inside `concurrency`), and a trial's result fields (`.correct`, `.isCorrect`, `finalHelpLevel`, `firstResponseLatencyMs`, `errorCorrectionCount`, `promptStepCount`). |

Also fixed while testing: a plain `exp` (a JWT claim, an exponent) was flagged as XP, because the
camelCase pattern accepted a lowercase `xp` after a letter. It now needs the capital (`totalXP`).
The scan of the ten real files stays clean. Not added: `coins`, `gems`, `tokens`. A name list can't
be complete; extend it when the product names one.

All six rule mutations are caught (underscore, camelCase, points, currency, the trial-result
fields, `.correct`). For the template change, four mutations: never entering the expression
(caught), ignoring the closing brace and returning to code instead of the template (both survived
the first tests; they needed cases where a comment follows the template, or the template text
holds an apostrophe, and are caught now), and not counting nested braces (caught).

## #221: Decorate dialog

| Comment | Valid? | What changed |
|---|---|---|
| `aria-modal="true"` but the background stays clickable and tabbable | **Valid** | While the dialog is open, everything else in its scene is marked `inert` (`useModalBackground`), and only what the hook set is cleared on close. Where `inert` isn't supported, focus landing in the scene outside the dialog goes back in. |

Two things the review didn't say, found while checking the full stack:
- **The first version would have made the whole page inert**, including the header and the
  Help/Stop/Break controls. Talk must stay reachable (review rule 1), so the hook stops at the
  nearest ancestor marked `data-modal-scope`, and the Playtime scene is that scope (#222). Tested
  on the real tablet component (#223): hotspots inert, a control outside the scene not.
- **Closing order.** The opener can't take focus back while it is still inert, and the focus
  restore ran first. The hook is now declared first so its cleanup runs first; a test records
  whether the opener is inert at the moment it is focused (jsdom doesn't model that itself).

Mutations caught: background never marked, inert never removed, removing an inert mark it did not
set, no focus guard, wrong order, no scope stop, focus guard ignoring the scope, and the scene not
being the scope.

## Not done

- Real-device check: `inert` and the focus guard are tested in jsdom, which doesn't enforce
  `inert`. VoiceOver and a real iPad are still to do.
