# AVAS-1: one validation registry for every V1 feature

Plan: AuXel V1 validation system (AVAS), deliverable 1. Owner go-ahead: 2026-12-21.

## Problem

V1 scope and validation are spread across six places, and nothing checks that they agree or that each V1 feature
is covered:

| Place | Holds | Gap |
|---|---|---|
| `docs/v1_intel` | The scope (§3, §4, §5, §9 lists; §10 exclusions; §18 amendments) | Prose only. A new bullet or amendment has no machine owner |
| `shared/featureRegistry.ts` | The 8 release flags and their V1.0 decisions | Covers flagged features only; Talk, BLM, crisis and the rest are "always on" with no record |
| `release/v1.0.features.json` | The approved V1.0 flag values | Duplicates `v1_0` in the registry; nothing compares them outside `release:manifest` |
| `release/v1-evidence-ledger.json` | 48 acceptance criteria and their evidence | No link from a criterion to the feature it validates |
| `release/test-gates.json` | 36 release test gates | Same |
| Tests | 534 test files | No record of which tests validate which feature |

So a V1 feature can be missing from validation without anything failing.

## Intended behaviour

### The registry: `release/v1-validation-registry.json`

One entry per V1 item, sorted by `id`. Each entry has:

| Field | Meaning |
|---|---|
| `id` | Stable kebab-case id |
| `class` | `feature` (flagged module), `core_capability` (always on), `infrastructure`, `release_control` |
| `title` | Plain name |
| `decision` | `always_on`, `release_flag` (state comes from `featureRegistry.ts`, never stored here), or `excluded` |
| `specRefs` | The scope items it owns: `§4/Talk AAC board` (a list bullet or §10 row) or `§8` (a whole section) |
| `amendments` | The §18 amendments that shape it (`A-4`) |
| `flags` | The `featureRegistry.ts` ids it is released under |
| `implementation` | Files or directories that implement it (must exist) |
| `notBuiltReason` | When `implementation` is empty: why it isn't built yet, stated. Reported as not built |
| `tests` | Test files that validate it (must exist) |
| `testGap` | When `tests` is empty: why, stated. Reported as unvalidated |
| `ledgerCriteria` | Ledger criterion ids it answers to |
| `testGates` | `test-gates.json` ids it answers to |
| `clinicalReview` | `{ required: true, reviewerRole }` or `{ required: false, reason }` |
| `owner` | The role that maintains the entry (`engineering` or `product-owner`); no personal names |

Items that are deliberately not features are listed at the top level with a reason: `sectionsWithoutEntry`,
`amendmentsWithoutEntry`, `criteriaWithoutEntry`, `gatesWithoutEntry`. An omission is therefore always explicit.

### The check: `npm run check:v1-registry` (in CI, next to `check:evidence-ledger`)

It fails, naming the item, when:
1. **Spec coverage:**
   - a bullet under an `Included components`, `Included capabilities`, `Required V1 capabilities` or
     `Excluded components` heading, or a §10 row, is owned by no entry, or by more than one;
   - a `specRef` names an item or section the spec doesn't have;
   - a spec section (`## N.`) is neither referenced nor listed in `sectionsWithoutEntry`.
2. **Amendments:** a §18 amendment is claimed by no entry and not listed without one, or both; or an unknown id is
   used.
3. **Flags:**
   - a `featureRegistry.ts` flag is owned by no entry, or by more than one, or an entry names an unknown flag;
   - an `always_on` entry has a flag, or a `release_flag` entry has none;
   - an `excluded` entry has a flag whose V1.0 decision is on;
   - `release/v1.0.features.json` lacks a flag, names an unknown one, or disagrees with `v1_0`.
4. **Ledger and gates:** a criterion or gate is claimed by no entry and not listed without one, or both; or an
   entry names an unknown id.
5. **Implementation links:**
   - an `implementation` or `tests` path doesn't exist;
   - a `tests` path isn't a test file;
   - an entry that isn't `excluded` has no implementation and no `notBuiltReason`, or has both;
   - an entry has neither tests nor a `testGap`, or both.
6. **Review and ownership:**
   - `clinicalReview` is required without a known reviewer role, or not required without a reason;
   - `owner` is not a known role.
7. **Structure:** a duplicate id, entries out of order, an unknown class or decision, or a missing field.

### The status view: `docs/release/V1_VALIDATION_STATUS.md`

Rendered by `npm run render:v1-registry`; CI fails when the committed file differs (the RC-1 pattern). Release
status is derived, never stored. The render shows:
- per entry: the decision and the current V1.0 flag state, the ledger criteria with their best passing level
  against the required one, the test count, the test gap, and the clinical reviewer;
- an "Unvalidated or incomplete" list:
  - entries with a test gap;
  - entries with no ledger criterion;
  - entries whose ledger criteria have no passing evidence;
  - clinical entries.

The output is deterministic: sorted, with no timestamps.

## Ownership and approval

- **Registry changes need the owner's review.** `release/v1-validation-registry.json` and the check script are
  added to `CODEOWNERS`, like the BLM sign-off and wall-exception files. This is enforced once branch protection
  requires code-owner review (audit F-12).
- **Marking an item "without entry" is a scope decision.** It needs the same review.
- **The registry records no approvals.** Clinical decisions go in protected approval records (AVAS-5). An entry's
  `clinicalReview` states only that a review is required, and by which role. Nothing here can mark a feature
  approved or release-eligible, and walled files and `approvedBy` are untouched.

## Not in this change

- **No feature behaviour changes,** and no flag or V1.0 decision changes. The registry only describes what main
  has. `release:manifest` and `check:evidence-ledger` keep running unchanged.
- **The release gate (AVAS-4)** and **the evidence extensions (AVAS-5).**
- **The scope amendments in PR #323 (A-20 to A-27).** When #323 merges, its new bullets and amendments make this
  check fail until they are registered. That is intended.

## Tests (`scripts/v1-registry.test.ts`)

- **A negative case per rule** in the check list, each asserting the message names the item. Then a minimal
  fixture that passes, and an unchanged render on repeat and on shuffled input.
- **The real repository:** the committed registry passes against the real spec, flags, manifest, ledger, gates and
  files, and the committed status view is current.

## Mutation check

Each rule is removed from the validator in turn; the suite must go red for each.

## Results (L1, 2026-12-21)

| Check | Result |
|---|---|
| Suite before the module existed | Red |
| `scripts/v1-registry.test.ts` | 42 of 42 pass |
| Mutations | 37 of 37 killed: each removes or weakens one rule |
| `check:v1-registry` on the real repository | OK, 28 entries; the render is unchanged on re-run |
| Merged with `main` and the open F-24 (#333) and D1 (#334) branches | Still OK, 28 entries (checked on a throwaway merge) |
| Against PR #323's amended spec | Fails and names A-20 to A-27, as intended (see "Not in this change") |
| tsc; `check:evidence-ledger`; banned-copy; gitleaks | Pass |
