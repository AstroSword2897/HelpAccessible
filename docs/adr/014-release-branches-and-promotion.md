# ADR 014: Release branches and promotion

**Status:** Proposed
**Date:** 2026-10-15
**Deciders:** Owner (pending acceptance)

## Context

Three branching rules were written at different times and disagree:

- `v1_intel` §18 A-6 (2026-10-10): "all work merges to `main` behind feature flags"; cut `release/v1.0`
  at release candidate.
- Earlier planning text mentioned a separate `v1` branch.
- `v1_intel` §18 A-9 (2026-10-14): feature branches and PRs go into a long-lived `dev` branch, and `dev`
  is promoted to `main` as a separate reviewed step.

In practice the older PRs merged straight to `main`. On 2026-10-15 `origin/dev` was 366 commits behind
`origin/main` and 0 ahead, so `dev` holds nothing `main` lacks.

`v1_intel` §11.2 requires a disciplined branch, merge and release-tag workflow in which uncommitted or
unmerged changes cannot reach production.

## Decision

1. **`dev` is the integration branch.** Every feature and fix branch is cut from `dev` with
   `--no-track` and its PR targets `dev`. Prefer a few whole PRs per area over long stacks (A-9).
2. **`main` is the promoted line.** `dev` reaches `main` only through a reviewed promotion PR, after the
   local CI mirror and the Postgres system tests pass on `dev` as a whole.
3. **`release/v1.0` is cut from `main` at the release candidate** and tagged (`v1.0.0-rc.N`, then
   `v1.0.0`). The tag names the exact commit that the release gates (`release/test-gates.json`) cite.
4. **No `v1` branch.** The release line is `release/v1.0`.
5. **Release fixes are made on `dev`** and cherry-picked onto `release/v1.0` (`git cherry-pick -x`, so the
   source commit is recorded). Nothing lands on `release/v1.0` that is not also on `dev`.
6. **Every feature ships behind a registered flag** (`shared/featureRegistry.ts`) with the production
   default off, until its gates pass. The Playtime routine runtime stays behind its flag, and the test that
   proves it never posts trials runs on every line.
7. **One-time catch-up (needs owner approval):** fast-forward `dev` to `main` (clean, as `dev` has no
   unique commits), then protect `main` against direct pushes so only promotion PRs reach it.

## Consequences

- A-6 is superseded by A-9 and this ADR. `V1_REMAINING_WORK.md` already says `dev` first.
- `main` stops receiving direct merges, so its CI result describes a reviewed promotion, not a single PR.
- A cherry-picked release fix is reviewed twice (once into `dev`, once onto `release/v1.0`).
- Until step 7 is done, new branches are cut from `origin/main`. That is identical to cutting from a
  fast-forwarded `dev`.

## Open (decisions for owners)

- Approve the fast-forward of `dev` and the branch protection on `main` (step 7). Branch protection needs
  repository admin access (`gh auth login` or the GitHub settings page).
- Whether `dev` also gets branch protection (required CI, no force-push).
- Who may approve a promotion PR into `main`.
