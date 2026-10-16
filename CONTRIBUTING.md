# Development Workflow

All contributors should follow the development lifecycle below when making changes to AuXel.

## 1. Understand Before Changing

Before modifying code:

- Identify the owning service/module.
- Review related architecture documentation.
- Confirm whether the behavior is:
  - Current and supported
  - Experimental
  - Planned / 🚧 unshipped
- For service boundaries, contracts, DB privileges, and extraction readiness, follow **[docs/GOVERNANCE.md](docs/GOVERNANCE.md)** (ownership, RFC classes, privilege bans, Tempo span attributes). Related: [SERVICE_BOUNDARIES.md](docs/SERVICE_BOUNDARIES.md), [SERVICE_CI.md](docs/SERVICE_CI.md), [SERVICE_CONTRACTS.md](docs/SERVICE_CONTRACTS.md). Behavioral Learning map: [BEHAVIORAL_LEARNING.md](docs/BEHAVIORAL_LEARNING.md). Module inventory snapshots: [BEHAVIORAL_LEARNING_NOTES.md](docs/BEHAVIORAL_LEARNING_NOTES.md), [ADAPTIVE_UI_NOTES.md](docs/ADAPTIVE_UI_NOTES.md), [PLAYTIME_NOTES.md](docs/PLAYTIME_NOTES.md).

Avoid introducing new patterns without documenting why they are needed.

---

## 2. Design the Change

Before implementation, consider:

- Does this belong in an existing service?
- Does this require a new abstraction?
- Does this change affect:
  - API contracts?
  - Database models?
  - Events?
  - User workflows?
  - Security boundaries?
  - Performance characteristics?

For larger changes, document the proposed design before coding.

---

## 3. Implement

During development:

- Follow existing project patterns.
- Keep modules focused on one responsibility.
- Avoid unnecessary dependencies.
- Prefer readable code over clever code.
- Add error handling for external systems.
- Do not expose sensitive user data in logs.

---

## 4. Test

Every change should include appropriate validation.

Minimum expectations:

| Change Type | Required Validation |
|---|---|
| API change | API tests |
| Database change | Migration validation |
| UI change | Component/interaction tests |
| Event change | Producer/consumer tests |
| Voice change | Pipeline validation |
| Adaptive logic | Behavior-engine tests; overload must keep Talk (`adaptiveEngine.test.ts`) |
| Probe / SPA routing | `npm run verify:routes` (`GET /health` JSON liveness, `/ready` checks, `/api` JSON 404) |
| Feature-flag / production hide | Flag unit test + UI render (nav / unavailable page), not only HTTP 404 |

Tests should verify expected behavior, not implementation details.

Local instructional-safety and privilege-guard scripts need **ripgrep** (`rg`): `brew install ripgrep` on macOS. CI installs it with `taiki-e/install-action` (not `apt-get update`, which can time out).

---

## 5. Branches and pull requests

- **Branch from `dev`, open the PR into `dev`.** `dev` is the long-lived integration branch; it is promoted to `main` as a separate, reviewed step. Do not open feature PRs against `main`, and do not push to it. Create ticket branches with `--no-track` (a branch tracking `origin/main` once pushed straight to `main`).
- **Few, whole PRs.** Group related tickets into one PR per area rather than a long stack of small ones: stacked PRs conflict whenever the one beneath them changes, and each carries the others' diffs. Keep areas independent so they merge in any order; where two areas edit the same file (for example `.github/workflows/ci.yml`, `shared/schema.ts`, `shared/routes.ts`), settle that overlap in one branch before opening the PRs.
- **Tier A changes** (security, authorization, child data, record integrity) follow: a document first (problem, intended behaviour, governance, who owns what, tests), then a failing test, then the fix, then a mutation check in an isolated worktree (break the fix on purpose; the test must fail), one file per commit. **Tier B** changes: a small PR with a failing test wherever behaviour changes.
- **Applied migrations never change.** `scripts/migrate.sh` refuses a changed checksum. Fix forward with the next free number (`npm run check:migration-numbers`) and a `_down` file.
- **Merge `dev` or `main` into your branch before asking for review**, and check the combination, not only your branch: two PRs that each pass can fail together (a table one adds that another's deletion list does not know; a storage key one renames that another's test still reads).
- **Release features ship off.** Every release-controlled flag defaults off in production; register it in `shared/featureRegistry.ts` and read it only through `isFeatureEnabled`. See [docs/V1_REMAINING_WORK.md](docs/V1_REMAINING_WORK.md).

---

## 6. Review

Before opening a PR, verify:

- [ ] The change solves the intended problem
- [ ] Existing functionality is not broken
- [ ] Tests cover important paths, including a failing test for the defect fixed
- [ ] `npm run check`, `npm test`, `npm run lint:changed` pass; Postgres-touching changes also pass `npm run test:system`
- [ ] Documentation reflects current behavior (README, the ticket document under `docs/backlog/`, `.env.example` for new variables)
- [ ] No planned features are represented as shipped
- [ ] No temporary debugging code remains

---

## 7. Maintainability Standards

AuXel code should prioritize:

### Clarity

Prefer:

```ts
const communicationPreference = getUserPreference();